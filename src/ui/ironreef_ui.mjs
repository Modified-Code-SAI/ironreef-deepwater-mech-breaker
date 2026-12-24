// First-Class AAA Tactical-SciFi Left-Blade UI & <=18% Corner Gameplay HUD for Ironreef: Deepwater Mech-Breaker
// Built atop createAAAStudioUISystem() (../engine/aaa_ui_ux_studio_kit.mjs) with tactical_scifi tokens:
//   - Orbitron display headers + Chakra Petch tabular numerals
//   - -4deg chamfered obsidian plates (#070B12 @ 84%), #22D3EE cyan & #F59E0B amber accents
//   - ZERO emojis, ZERO prose paragraphs, ZERO center-zone opaque HUD boxes, ZERO pointer-lock traps
//   - Strict <= 18% HUD screen coverage, <= 28 HUD words, <= 6 words per HUD element
//   - Desktop-only tactical HUD (<= 14% coverage, <= 28 words, 0 emojis, 32:9 safe-zone clamp)

import { createAAAStudioUISystem } from '../engine/aaa_ui_ux_studio_kit.mjs';
import * as SimConstants from '../sim/constants.mjs';
import {
  COLORBLIND_PRESETS,
  VALID_COLORBLIND_MODES,
  VALID_HUD_SCALES,
} from './v2_tactical_overlays.mjs';
import { loadSavedTurnConfig, saveTurnConfig } from '../net/v2_lag_comp_ice.mjs';
import { injectV3MenuStyles } from './v3_menu_styles.mjs';
import { createV3TitleDock } from './v3_menu_dock.mjs';
import {
  V3_HUD_ICONS,
  buildCore6AbilityDockHtml,
  buildShelfRelicRailHtml,
  buildV3AimReticleHtml,
  buildV3LockReticleHtml,
  createV3HudReticleController,
  injectV3HudStyles,
} from './v3_hud_reticle.mjs';
import {
  exportProfileJson,
  importProfileJson,
  loadProfileVerified,
  saveProfileAtomic,
} from './panels/v5_save_profile.mjs';
import {
  buildLiverySwatchCardsHtml,
  formatDesktopQualityLabel,
  normalizeDesktopQuality,
} from './panels/v7_desktop_options_and_livery.mjs';
import {
  injectV5HudPolishStyles,
  resolveHudMarkerOverlaps,
} from './panels/v5_hud_layout_solver.mjs';
import {
  applyHudExclusion,
  buildCardinalCompassSvg,
  collectActiveHudExclusionRects,
} from './v9_hud_and_map_polish.mjs';
import {
  HardingFlashGuard,
  getActionGlyph,
  renderKeybindControlsPanel,
  syncHudInputGlyphs,
} from './panels/v5_accessibility_and_input_glyphs.mjs';
import {
  applyDocumentDirection,
  getLocale,
  getTextDir,
  initI18n,
  setLocale,
  setTextDir,
  t,
} from '../i18n/index.mjs';
import { ModalFocusStack } from './v10_focus_and_gamepad_nav.mjs';
import { evaluateAchievements } from '../sim/v5_synergies_and_progression.mjs';
import {
  AUDIO_DYNAMIC_RANGE_ORDER,
  AUDIO_DYNAMIC_RANGE_PRESETS,
  normalizeDynamicRangePreset,
} from '../audio/v5_dynamic_range_and_bus.mjs';
import {
  DEFAULT_DEVICE_SETTINGS,
  HARDWARE_SETTING_KEYS,
  LEGACY_V8_SAVE_KEY,
  buildPortableExportPayload,
  loadDeviceSettings,
  loadLegacyV8IfPresent,
  resetAllCampaignKeys,
  saveDeviceSettings,
  splitSettingsAndProfile,
} from '../sim/v10_save_manager.mjs';
import { computePolynomialUpgradeCost } from '../sim/v10_economy_and_endgame.mjs';
import { normalizeCoreUpgrades, normalizeFrameMasteryXp } from '../sim/v12_mech_advancements.mjs';
import { normalizeV8SaveState } from '../sim/v8_loadouts_and_save.mjs';

const { MATCH_MODES, MECH_FRAMES, SALVAGE_UPGRADES } = SimConstants;

const getExpeditionOperations = () => SimConstants.EXPEDITION_OPERATIONS || {};
const getOperationOrder = () =>
  SimConstants.OPERATION_ORDER || Object.keys(getExpeditionOperations());
const getMechLiveries = () => SimConstants.MECH_LIVERIES || {};
const getPilotRankInfo = (totalSalvage) =>
  typeof SimConstants.computePilotRank === 'function'
    ? SimConstants.computePilotRank(totalSalvage)
    : { rank: 1, title: 'REEF DIVER', minSalvage: 0, nextMinSalvage: 1200, progress01: 0 };
const computeDebriefGrade = (params) =>
  typeof SimConstants.computeOperationGrade === 'function'
    ? SimConstants.computeOperationGrade(params)
    : params?.victory
      ? 'A'
      : 'C';

const FALLBACK_EXPEDITION_CONTRACTS = Object.freeze({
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
});

const FALLBACK_FRAME_MODULES = Object.freeze({
  breaker_twin_overclock: {
    id: 'breaker_twin_overclock',
    frameId: 'breaker',
    label: 'CAVITATION OVERCLOCK',
    desc: '+18% Fire Rate & 6.5s Sonar Tag',
    cost: 400,
  },
  goliath_slag_injector: {
    id: 'goliath_slag_injector',
    frameId: 'goliath',
    label: 'THERMAL SLAG CORES',
    desc: '+35% Burn DoT & 38m Shock-Pulse',
    cost: 450,
  },
  specter_phase_cloak: {
    id: 'specter_phase_cloak',
    frameId: 'specter',
    label: 'PHASE DECOY CAPACITOR',
    desc: '+0.12s Graze & Wider EMP Jam',
    cost: 425,
  },
});

const FALLBACK_BLACK_BOX_CODEX = Object.freeze({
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
    text: 'A biomechanical trench leviathan evolved around hydrothermal reactor leaks. Anchor harpoons to basalt arches when its phase-two maelstrom begins pulling.',
  },
});

const getExpeditionContracts = () => SimConstants.EXPEDITION_CONTRACTS || FALLBACK_EXPEDITION_CONTRACTS;
const getFrameModules = () => SimConstants.FRAME_MODULES || FALLBACK_FRAME_MODULES;
const getBlackBoxCodex = () => SimConstants.BLACK_BOX_CODEX || FALLBACK_BLACK_BOX_CODEX;

const STORAGE_KEY = 'ironreef_profile_v1';

const VALID_SCREEN_SHAKES = Object.freeze([1.0, 0.5, 0.0]);
const VALID_FOVS = Object.freeze([62, 70, 76]);
const VALID_SENSITIVITIES = Object.freeze([0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0]);

function sanitizeMouseSensitivity(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_PROFILE.mouseSensitivity;
  return Math.round(Math.max(0.10, Math.min(2.50, n)) * 20) / 20;
}
const VALID_MOTION_BLURS = Object.freeze([0.0, 0.5, 1.0]);
const VALID_WINGMAN_MODES = Object.freeze(['solo', 'escort_1', 'escort_2']);
const WINGMAN_LABELS = Object.freeze({ solo: 'SOLO', escort_1: '+1 WING', escort_2: '+2 WING' });
const CODEX_PAGE_SIZE = 4;

const DEFAULT_PROFILE = Object.freeze({
  salvageBank: 450,
  totalSalvageEarned: 0,
  selectedFrameId: 'breaker',
  selectedOperationId: 'op_1_sunlit_shelf',
  selectedContractId: 'black_box_sweep',
  selectedLiveryId: 'pelagic_standard',
  unlockedLiveries: ['pelagic_standard'],
  completedOperations: [],
  bestGrades: {},
  upgrades: {
    pressure_hull: 0,
    cavitation_jets: 0,
    weapon_core: 0,
    resonance_winch: 0,
    sonar_optics: 0,
  },
  frameMasteryXp: { breaker: 0, goliath: 0, specter: 0 },
  unlockedMods: {},
  equippedModByFrame: {
    breaker: null,
    goliath: null,
    specter: null,
  },
  unlockedCodex: ['log_armada'],
  careerStats: {
    dives: 0,
    victories: 0,
    kills: 0,
    breachRips: 0,
    hydroGrazes: 0,
    leviathansSlain: 0,
    maxDepthM: 0,
    endlessBestSalvage: 0,
  },
  highVisibility: false,
  fpsOverlay: false,
  quality: 'high',
  volume: 0.85,
  musicVolume: 0.72,
  sfxVolume: 0.90,
  voVolume: 0.95,
  uiVolume: 0.75,
  ambienceVolume: 0.80,
  audioDynamicRange: 'full_cinema',
  monoMix: false,
  tinnitusNotchHz: 0,
  soundRadar: false,
  subtitleScale: 1.0,
  reducedMotion: false,
  reducedFlash: false,
  locale: 'en-US',
  textDir: 'ltr',
  unlockedAchievements: [],
  sinkInventory: { repairKits: 0, relicInsurance: 0, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 },
  v8Campaign: null,
  mouseSensitivity: 1.0,
  invertPitch: false,
  screenShake: 1.0, // 1.0 | 0.5 | 0.0
  fov: 62, // 62 | 70 | 76
  radioComms: true,
  subtitles: true,
  colorblindMode: 'default', // 'default' | 'deuteranopia' | 'protanopia' | 'tritanopia'
  motionBlur: 0.5, // 0.0 | 0.5 | 1.0
  hudScale: 1.0, // 0.85 | 1.0 | 1.15
  pointerLock: true, // desktop default ON (auto-bypassed in ?agent=1; toggleable in Options)
  pointerLockMigratedV5: true, // one-time migration upgrades legacy saves holding pointerLock: false
  missionGuidance: true, // toggleable via [H], Title Dock, or Options
  wingmanMode: 'solo', // 'solo' | 'escort_1' | 'escort_2'
  onboardingDone: false,
});

const stripNonAsciiEmoji = (s) =>
  String(s || '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .trim();

export function loadIronreefProfile() {
  const contracts = getExpeditionContracts();
  const frameMods = getFrameModules();
  const codex = getBlackBoxCodex();
  const ops = getExpeditionOperations();
  const liveries = getMechLiveries();
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return structuredClone(DEFAULT_PROFILE);
    }
    const verified = loadProfileVerified(window.localStorage, STORAGE_KEY);
    const devSettingsRes = loadDeviceSettings(window.localStorage);
    const devSettings = devSettingsRes.settings || DEFAULT_DEVICE_SETTINGS;
    const legacyV8 = loadLegacyV8IfPresent(window.localStorage);
    if (!verified.rawProfile && devSettingsRes.status === 'empty' && !legacyV8) return structuredClone(DEFAULT_PROFILE);
    const parsed = { ...(verified.rawProfile || {}) };
    for (const hk of HARDWARE_SETTING_KEYS) {
      if (devSettingsRes.status !== 'empty' && devSettings[hk] !== undefined && devSettings[hk] !== null) {
        if (hk === 'pointerLock' && parsed.pointerLockMigratedV5 !== true && parsed.pointerLock === false) continue;
        parsed[hk] = devSettings[hk];
      }
    }

    const parsedMods = {};
    if (parsed?.unlockedMods && typeof parsed.unlockedMods === 'object') {
      for (const [k, v] of Object.entries(parsed.unlockedMods)) {
        if (v && frameMods[k]) parsedMods[k] = true;
      }
    }

    const equippedModByFrame = { breaker: null, goliath: null, specter: null };
    for (const fId of ['breaker', 'goliath', 'specter']) {
      const candidate = parsed?.equippedModByFrame?.[fId];
      if (candidate && parsedMods[candidate] && frameMods[candidate]?.frameId === fId) {
        equippedModByFrame[fId] = candidate;
      } else {
        const firstUnlocked = Object.values(frameMods).find((m) => m && m.frameId === fId && parsedMods[m.id]);
        equippedModByFrame[fId] = firstUnlocked ? firstUnlocked.id : null;
      }
    }

    const rawCodex = Array.isArray(parsed?.unlockedCodex) ? parsed.unlockedCodex : DEFAULT_PROFILE.unlockedCodex;
    const validCodex = Array.from(new Set(rawCodex.filter((id) => typeof id === 'string' && codex[id])));
    if (!validCodex.includes('log_armada') && codex.log_armada) validCodex.unshift('log_armada');

    const rawLiveries = Array.isArray(parsed?.unlockedLiveries)
      ? parsed.unlockedLiveries
      : DEFAULT_PROFILE.unlockedLiveries;
    const validLiveries = Array.from(
      new Set([
        ...DEFAULT_PROFILE.unlockedLiveries.filter((id) => !Object.keys(liveries).length || liveries[id]),
        ...rawLiveries.filter((id) => typeof id === 'string' && (!Object.keys(liveries).length || liveries[id])),
      ])
    );
    const selectedLiveryId =
      typeof parsed?.selectedLiveryId === 'string' && validLiveries.includes(parsed.selectedLiveryId)
        ? parsed.selectedLiveryId
        : DEFAULT_PROFILE.selectedLiveryId;

    const selectedOperationId =
      typeof parsed?.selectedOperationId === 'string' && (!Object.keys(ops).length || ops[parsed.selectedOperationId])
        ? parsed.selectedOperationId
        : DEFAULT_PROFILE.selectedOperationId;

    const completedOperations = Array.isArray(parsed?.completedOperations)
      ? Array.from(new Set(parsed.completedOperations.filter((id) => typeof id === 'string' && (!Object.keys(ops).length || ops[id]))))
      : [];

    const bestGrades = {};
    if (parsed?.bestGrades && typeof parsed.bestGrades === 'object') {
      for (const [k, g] of Object.entries(parsed.bestGrades)) {
        if (['S', 'A', 'B', 'C'].includes(g) && (!Object.keys(ops).length || ops[k])) {
          bestGrades[k] = g;
        }
      }
    }

    const rawCareer = parsed?.careerStats && typeof parsed.careerStats === 'object' ? parsed.careerStats : {};
    const careerStats = {
      dives: Math.max(0, Math.round(Number(rawCareer.dives) || 0)),
      victories: Math.max(0, Math.round(Number(rawCareer.victories) || 0)),
      kills: Math.max(0, Math.round(Number(rawCareer.kills) || 0)),
      breachRips: Math.max(0, Math.round(Number(rawCareer.breachRips) || 0)),
      hydroGrazes: Math.max(0, Math.round(Number(rawCareer.hydroGrazes) || 0)),
      leviathansSlain: Math.max(0, Math.round(Number(rawCareer.leviathansSlain) || 0)),
      maxDepthM: Math.max(0, Math.round(Number(rawCareer.maxDepthM) || 0)),
      endlessBestSalvage: Math.max(0, Math.round(Number(rawCareer.endlessBestSalvage) || 0)),
    };

    const rawShake = Number(parsed?.screenShake);
    const screenShake = VALID_SCREEN_SHAKES.find((v) => Math.abs(v - rawShake) < 0.05) ?? DEFAULT_PROFILE.screenShake;
    const rawFov = Number(parsed?.fov);
    const fov = VALID_FOVS.includes(rawFov) ? rawFov : DEFAULT_PROFILE.fov;
    const mouseSensitivity = sanitizeMouseSensitivity(parsed?.mouseSensitivity);
    const rawBlur = Number(parsed?.motionBlur);
    const motionBlur =
      VALID_MOTION_BLURS.find((v) => Math.abs(v - rawBlur) < 0.05) ?? DEFAULT_PROFILE.motionBlur;
    const rawScale = Number(parsed?.hudScale);
    const hudScale =
      VALID_HUD_SCALES.find((v) => Math.abs(v - rawScale) < 0.03) ?? DEFAULT_PROFILE.hudScale;
    const colorblindMode = VALID_COLORBLIND_MODES.includes(parsed?.colorblindMode)
      ? parsed.colorblindMode
      : DEFAULT_PROFILE.colorblindMode;

    const alreadyMigratedPlock = parsed?.pointerLockMigratedV5 === true;
    const resolvedPointerLock = alreadyMigratedPlock
      ? (typeof parsed?.pointerLock === 'boolean' ? parsed.pointerLock : DEFAULT_PROFILE.pointerLock)
      : true;

    const normalized = {
      salvageBank: Math.max(0, Number(parsed?.salvageBank ?? DEFAULT_PROFILE.salvageBank) || 0),
      totalSalvageEarned: Math.max(0, Number(parsed?.totalSalvageEarned ?? 0) || 0),
      selectedFrameId: MECH_FRAMES[parsed?.selectedFrameId] ? parsed.selectedFrameId : 'breaker',
      selectedOperationId,
      selectedContractId: contracts[parsed?.selectedContractId]
        ? parsed.selectedContractId
        : DEFAULT_PROFILE.selectedContractId,
      selectedLiveryId,
      unlockedLiveries: validLiveries,
      completedOperations,
      bestGrades,
      upgrades: normalizeCoreUpgrades(parsed?.upgrades),
      frameMasteryXp: normalizeFrameMasteryXp(parsed?.frameMasteryXp),
      unlockedMods: parsedMods,
      equippedModByFrame,
      unlockedCodex: validCodex,
      careerStats,
      highVisibility: !!parsed?.highVisibility,
      fpsOverlay: !!parsed?.fpsOverlay,
      quality: normalizeDesktopQuality(parsed?.quality, 'high'),
      volume: Math.max(0, Math.min(1, Number(parsed?.volume ?? 0.85))),
      musicVolume: Math.max(0, Math.min(1, Number(parsed?.musicVolume ?? 0.72))),
      sfxVolume: Math.max(0, Math.min(1, Number(parsed?.sfxVolume ?? 0.90))),
      voVolume: Math.max(0, Math.min(1, Number(parsed?.voVolume ?? 0.95))),
      uiVolume: Math.max(0, Math.min(1, Number(parsed?.uiVolume ?? 0.75))),
      ambienceVolume: Math.max(0, Math.min(1, Number(parsed?.ambienceVolume ?? 0.80))),
      audioDynamicRange: normalizeDynamicRangePreset(parsed?.audioDynamicRange || DEFAULT_PROFILE.audioDynamicRange),
      monoMix: parsed?.monoMix === true,
      tinnitusNotchHz: [0, 2500, 4000, 6000].includes(Number(parsed?.tinnitusNotchHz)) ? Number(parsed.tinnitusNotchHz) : 0,
      soundRadar: parsed?.soundRadar === true,
      subtitleScale: [1.0, 1.25, 1.5, 1.75, 2.0].includes(Number(parsed?.subtitleScale)) ? Number(parsed.subtitleScale) : 1.0,
      reducedMotion: parsed?.reducedMotion === true,
      reducedFlash: parsed?.reducedFlash === true,
      locale: parsed?.locale === 'pseudo' ? 'pseudo' : 'en-US',
      textDir: parsed?.textDir === 'rtl' ? 'rtl' : 'ltr',
      unlockedAchievements: Array.isArray(parsed?.unlockedAchievements) ? Array.from(new Set(parsed.unlockedAchievements.filter((x) => typeof x === 'string'))) : [],
      sinkInventory: (parsed?.sinkInventory && typeof parsed.sinkInventory === 'object')
        ? {
            repairKits: Math.max(0, Math.round(Number(parsed.sinkInventory.repairKits) || 0)),
            relicInsurance: Math.max(0, Math.round(Number(parsed.sinkInventory.relicInsurance) || 0)),
            rerollTokens: Math.max(0, Math.round(Number(parsed.sinkInventory.rerollTokens) || 0)),
            overclockTier: Math.max(0, Math.min(3, Math.round(Number(parsed.sinkInventory.overclockTier) || 0))),
            prestigeRank: Math.max(0, Math.round(Number(parsed.sinkInventory.prestigeRank) || 0)),
          }
        : { repairKits: 0, relicInsurance: 0, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 },
      mouseSensitivity,
      invertPitch: parsed?.invertPitch === true,
      screenShake,
      fov,
      radioComms: parsed?.radioComms !== false,
      subtitles: parsed?.subtitles !== false,
      colorblindMode,
      motionBlur,
      hudScale,
      pointerLock: resolvedPointerLock,
      pointerLockMigratedV5: true,
      missionGuidance: typeof parsed?.missionGuidance === 'boolean' ? parsed.missionGuidance : DEFAULT_PROFILE.missionGuidance,
      wingmanMode: VALID_WINGMAN_MODES.includes(parsed?.wingmanMode) ? parsed.wingmanMode : DEFAULT_PROFILE.wingmanMode,
      onboardingDone: parsed?.onboardingDone === true,
      v8Campaign: parsed?.v8Campaign
        ? normalizeV8SaveState(parsed.v8Campaign)
        : (legacyV8 ? normalizeV8SaveState(legacyV8) : null),
    };
    if (legacyV8) {
      saveProfileAtomic(window.localStorage, STORAGE_KEY, normalized);
      try {
        window.localStorage.removeItem(LEGACY_V8_SAVE_KEY);
        window.localStorage.removeItem(`${LEGACY_V8_SAVE_KEY}.bak`);
      } catch (_) {}
    } else if (!alreadyMigratedPlock && parsed?.pointerLock === false) {
      saveProfileAtomic(window.localStorage, STORAGE_KEY, normalized);
    }
    return normalized;
  } catch (_) {
    return structuredClone(DEFAULT_PROFILE);
  }
}

export function resetIronreefProfile() {
  const fresh = structuredClone(DEFAULT_PROFILE);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      resetAllCampaignKeys(window.localStorage);
    }
  } catch (_) {}
  saveIronreefProfile(fresh);
  return fresh;
}

export function saveIronreefProfile(profile) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const { settings, profile: portable } = splitSettingsAndProfile(profile);
    saveDeviceSettings(window.localStorage, settings);
    return saveProfileAtomic(window.localStorage, STORAGE_KEY, portable);
  } catch (_) {
    return false;
  }
}

export function getUpgradeCost(upgradeId, currentTier) {
  const spec = SALVAGE_UPGRADES[upgradeId];
  if (!spec) return 9999;
  return computePolynomialUpgradeCost(spec.baseCost, currentTier);
}

// Custom inline SVG vector skill & reticle icons (zero emojis)
export const IRONREEF_SVG_ICONS = Object.freeze({
  autocannon: V3_HUD_ICONS.autocannon,
  harpoon: V3_HUD_ICONS.harpoon,
  sonar: V3_HUD_ICONS.sonar,
  torpedo: V3_HUD_ICONS.torpedo,
  parry: V3_HUD_ICONS.parry,
  overdrive: V3_HUD_ICONS.overdrive,
});

const MECH_ROSTER_LIST = [
  {
    id: 'breaker',
    codeName: MECH_FRAMES.breaker.codeName,
    displayName: MECH_FRAMES.breaker.displayName,
    role: MECH_FRAMES.breaker.role,
    portraitUrl: './assets/portraits/mech_breaker.png',
    accent: '#22D3EE',
    stats: [76, 84, 68], // Hull, Thrust, Depth
  },
  {
    id: 'goliath',
    codeName: MECH_FRAMES.goliath.codeName,
    displayName: MECH_FRAMES.goliath.displayName,
    role: MECH_FRAMES.goliath.role,
    portraitUrl: './assets/portraits/mech_goliath.png',
    accent: '#F59E0B',
    stats: [98, 66, 98],
  },
  {
    id: 'specter',
    codeName: MECH_FRAMES.specter.codeName,
    displayName: MECH_FRAMES.specter.displayName,
    role: MECH_FRAMES.specter.role,
    portraitUrl: './assets/portraits/mech_specter.png',
    accent: '#38BDF8',
    stats: [64, 98, 62],
  },
];

const CONTROLS_TABLE = [
  ['DIVE / ASCEND', 'MOUSE + W'],
  ['SURGE / STRAFE', 'W A S D'],
  ['HOVER UP / DOWN', 'SPACE / CTRL'],
  ['HYDRO-BOOST', 'SHIFT'],
  ['AUTOCANNON', 'LMB'],
  ['HARPOON / RIP', 'RMB'],
  ['ACTIVE SONAR', 'Q'],
  ['TORPEDO SALVO', 'E'],
  ['COUNTER-PARRY', 'X / MB4'],
  ['SEABED MAG-LOCK', 'Z / L3'],
  ['OVERDRIVE SURGE', 'V / R3'],
  ['REPAIR HULL', '4'],
  ['MINE / INTERACT', 'F'],
  ['MISSION GUIDANCE', 'H'],
  ['QUICK-PING WHEEL', 'G / MMB'],
  ['FIELD AUGMENT', '1 / 2 / 3'],
  ['FLOODLIGHT', 'L'],
  ['GAMEPAD', 'DUAL-STICK'],
  ['MOOD CYCLE', 'T'],
  ['FREE CURSOR / PAUSE', 'ESC'],
];

/**
 * Create the complete Ironreef tactical-sci-fi Left-Blade UI, <=18% Corner HUD,
 * persistent Mech Bay upgrades, Online Room drawer, Esc Pause/Accessibility blade,
 * and desktop-only 16:9..32:9 ultra-wide safe-zone clamping.
 */
export function createIronreefUI({
  onStartDive = () => {},
  onStartTrainingDive = null,
  onSelectMech = () => {},
  onSelectLivery = () => {},
  onSelectOperation = () => {},
  onWingmanModeChange = () => {},
  onMissionGuidanceChange = () => {},
  onUpgradesChanged = () => {},
  onHostRoom = async () => ({ ok: true, roomCode: 'K7M4' }),
  onJoinRoom = async () => ({ ok: false }),
  onLeaveRoom = () => {},
  onCopyInvite = null,
  onTurnConfigChange = () => {},
  onModeChange = () => {},
  onQualityChange = () => {},
  onVolumeChange = () => {},
  onMusicVolumeChange = () => {},
  onSfxVolumeChange = () => {},
  onDynamicRangeChange = () => {},
  onKeybindChange = null,
  onResetKeybinds = null,
  getKeybinds = null,
  onHighVisibilityChange = () => {},
  onSettingsChange = () => {},
  onProfileReset = () => {},
  onFpsToggle = () => {},
  onPauseChange = () => {},
  onResumeFromPause = () => {},
  onBeforeEnterPlay = () => {},
  onReturnToTitle = () => {},
  onUiSound = () => {},
  audioCallbacks = null,
} = {}) {
  const playUiAudio = (kind = 'confirm') => {
    if (kind === 'hover') {
      if (typeof audioCallbacks?.onHover === 'function') audioCallbacks.onHover();
      else onUiSound('hover');
    } else if (kind === 'back') {
      if (typeof audioCallbacks?.onBack === 'function') audioCallbacks.onBack();
      else onUiSound('back');
    } else if (kind === 'tab') {
      if (typeof audioCallbacks?.onTab === 'function') audioCallbacks.onTab();
      else onUiSound('tab');
    } else {
      if (typeof audioCallbacks?.onConfirm === 'function') audioCallbacks.onConfirm();
      else onUiSound('confirm');
    }
  };
  const profile = loadIronreefProfile();
  initI18n();
  if (typeof window !== 'undefined' && !window.location?.search?.includes('lang=') && profile.locale) setLocale(profile.locale);
  if (typeof window !== 'undefined' && !window.location?.search?.includes('dir=') && profile.textDir) setTextDir(profile.textDir);
  applyDocumentDirection(document);
  const modalFocus = new ModalFocusStack();
  const flashGuard = new HardingFlashGuard({ reducedFlash: profile.reducedFlash === true, maxPerSec: 3 });
  let activeInputDevice = 'kbm';
  let screen = 'TITLE'; // 'TITLE' | 'MECH_BAY' | 'ONLINE' | 'PLAYING' | 'PAUSED' | 'RESULT'
  let previousScreen = 'TITLE';
  let selectedMode = (getExpeditionOperations()[profile.selectedOperationId]?.mode) || 'coop_pve';
  let pauseTab = 'SYSTEM';
  let activeRoomCode = '';
  let isRoomHost = false;
  let showFps = false; // Always OFF by default in player mode
  let codexOpen = false;
  let codexPage = 0;
  let turnDrawerOpen = false;
  let resetConfirmArmed = false;
  let resetConfirmTimer = null;
  let promptTimer = null;
  let hitmarkerTimer = null;
  let recoilTimer = null;
  let hitVigTimer = null;
  let lastHpPct = 100;
  let trailTimer = null;
  const completedOnboarding = new Set(profile.onboardingDone ? ['sonar', 'vault', 'extract'] : []);

  // Bootstrap fonts & base kit tokens via createAAAStudioUISystem('tactical_scifi'),
  // then replace its generic DOM layer cleanly with Ironreef's specialized HUD & blades
  // so zero duplicate DOM nodes or word bloat ever exist.
  const baseKit = createAAAStudioUISystem({
    theme: 'tactical_scifi',
    gameTitle: 'IRONREEF',
    tagline: 'DEEPWATER MECH-BREAKER',
    roster: MECH_ROSTER_LIST.map((m) => ({
      id: m.id,
      name: m.displayName,
      portraitUrl: m.portraitUrl,
      accent: m.accent,
      stats: m.stats,
    })),
    arenas: [{ id: 'ironreef_shelf', name: 'IRONREEF TRENCH', previewUrl: './assets/references/02_environment_world_vista.png' }],
    enableOnlineMultiplayer: true,
  });

  // Hide generic kit layer cleanly so Ironreef owns the sole active UI layer
  const genericLayers = document.querySelectorAll('.aaa-ui-layer');
  genericLayers.forEach((el) => {
    el.style.display = 'none';
    el.setAttribute('aria-hidden', 'true');
  });

  // Inject specialized Ironreef tactical_scifi stylesheet
  const styleId = 'ironreef-ui-styles';
  if (!document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      .ir-ui-root {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 40;
        font-family: 'Chakra Petch', sans-serif;
        font-variant-numeric: tabular-nums;
        color: #E2F1F8;
        user-select: none;
        -webkit-user-select: none;
        overflow: hidden;
      }
      /* Asymmetric Left-Blade Menu (left 33% column over live 3D ocean camera) */
      .ir-blade-overlay {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: flex-start;
        padding: 24px 0 24px clamp(18px, 4vw, 52px);
        background: linear-gradient(90deg, rgba(4, 8, 16, 0.90) 0%, rgba(4, 8, 16, 0.64) 34%, rgba(4, 8, 16, 0.0) 68%);
        pointer-events: auto;
        z-index: 50;
      }
      .ir-blade-col {
        width: min(390px, 33vw);
        min-width: 310px;
        max-width: 90vw;
        max-height: calc(100vh - 28px);
        overflow-y: auto;
        overflow-x: hidden;
        padding: 2px 10px 4px 6px;
        scrollbar-width: none;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .ir-blade-col.ir-bay-shell {
        overflow: hidden;
        gap: 6px;
      }
      .ir-bay-scroll {
        flex: 1 1 auto;
        min-height: 0;
        max-height: 468px;
        overflow-y: auto;
        overflow-x: hidden;
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding-right: 4px;
        scrollbar-width: thin;
        scrollbar-color: rgba(34, 211, 238, 0.45) rgba(7, 11, 18, 0.4);
      }
      .ir-blade-col::-webkit-scrollbar {
        display: none;
      }
      .ir-kicker {
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.24em;
        color: #22D3EE;
        text-transform: uppercase;
      }
      .ir-title {
        font-family: 'Orbitron', sans-serif;
        font-size: clamp(32px, 4.2vw, 52px);
        font-weight: 900;
        line-height: 0.96;
        letter-spacing: 0.05em;
        color: #F8FAFC;
        text-shadow: 0 4px 24px rgba(34, 211, 238, 0.35);
        margin-bottom: 6px;
      }
      .ir-subtitle {
        font-family: 'Orbitron', sans-serif;
        font-size: 24px;
        font-weight: 900;
        letter-spacing: 0.08em;
        color: #F8FAFC;
      }
      .ir-plate {
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.26);
        clip-path: polygon(0% 0%, calc(100% - 14px) 0%, 100% 14px, 100% 100%, 14px 100%, 0% calc(100% - 14px));
        transform: skewX(-4deg);
      }
      .ir-plate-inner {
        transform: skewX(4deg);
      }
      .ir-btn {
        pointer-events: auto;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 13px 20px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.24);
        border-left: 4px solid rgba(34, 211, 238, 0.45);
        color: #E2F1F8;
        font-family: 'Orbitron', sans-serif;
        font-size: 15px;
        font-weight: 700;
        letter-spacing: 0.10em;
        text-transform: uppercase;
        clip-path: polygon(0% 0%, calc(100% - 14px) 0%, 100% 14px, 100% 100%, 14px 100%, 0% calc(100% - 14px));
        transform: skewX(-4deg);
        transition: transform 0.12s ease, background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
      }
      .ir-btn:hover {
        border-color: #22D3EE;
        border-left-color: #22D3EE;
        background: linear-gradient(90deg, rgba(34, 211, 238, 0.22), rgba(7, 11, 18, 0.92));
        color: #F8FAFC;
        transform: skewX(-4deg) translateX(6px);
      }
      .ir-btn[data-primary="true"] {
        border-color: rgba(245, 158, 11, 0.65);
        border-left-color: #F59E0B;
        background: linear-gradient(90deg, rgba(245, 158, 11, 0.24), rgba(7, 11, 18, 0.92));
        color: #F8FAFC;
      }
      .ir-btn[data-primary="true"]:hover {
        border-color: #F59E0B;
        background: linear-gradient(90deg, rgba(245, 158, 11, 0.38), rgba(7, 11, 18, 0.96));
      }
      .ir-btn-sm {
        padding: 8px 12px;
        font-size: 12px;
        gap: 8px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ir-btn > span:first-child,
      .ir-dock-cta > span:first-child,
      .ir-op-brief-title {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
      }
      .ir-mech-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
      }
      .ir-mech-card {
        pointer-events: auto;
        cursor: pointer;
        position: relative;
        background: rgba(7, 11, 18, 0.88);
        border: 2px solid rgba(34, 211, 238, 0.22);
        clip-path: polygon(0% 0%, calc(100% - 10px) 0%, 100% 10px, 100% 100%, 10px 100%, 0% calc(100% - 10px));
        overflow: hidden;
        transition: border-color 0.12s ease, transform 0.12s ease;
      }
      .ir-mech-card img {
        display: block;
        width: 100%;
        aspect-ratio: 4 / 3;
        object-fit: cover;
        object-position: center 15%;
        background: #091322;
      }
      .ir-mech-card-lbl {
        padding: 3px 6px;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-align: center;
        color: #CBD5E1;
        background: rgba(4, 8, 15, 0.92);
      }
      .ir-mech-card[data-active="true"] {
        border-color: #22D3EE;
        box-shadow: 0 0 16px rgba(34, 211, 238, 0.35);
        transform: translateY(-2px);
      }
      .ir-mech-card[data-active="true"] .ir-mech-card-lbl {
        color: #22D3EE;
      }
      .ir-stat-panel {
        padding: 6px 12px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .ir-stat-row {
        display: grid;
        grid-template-columns: 62px 1fr 34px;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        color: #94A3B8;
      }
      .ir-stat-track {
        height: 5px;
        background: rgba(255, 255, 255, 0.10);
        overflow: hidden;
      }
      .ir-stat-fill {
        height: 100%;
        background: linear-gradient(90deg, #0891B2, #22D3EE);
        transition: width 0.2s ease;
      }
      .ir-upgrade-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .ir-upgrade-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 5px 10px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.20);
      }
      .ir-upgrade-name {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.06em;
        color: #E2F1F8;
        text-transform: uppercase;
      }
      .ir-pips {
        display: flex;
        gap: 3px;
        margin-top: 3px;
      }
      .ir-pip {
        width: 14px;
        height: 4px;
        background: rgba(255, 255, 255, 0.14);
      }
      .ir-pip[data-on="true"] {
        background: #F59E0B;
      }
      .ir-upg-btn {
        pointer-events: auto;
        cursor: pointer;
        padding: 5px 10px;
        background: rgba(34, 211, 238, 0.16);
        border: 1px solid #22D3EE;
        color: #22D3EE;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
      }
      .ir-upg-btn:disabled {
        opacity: 0.35;
        cursor: default;
        border-color: #475569;
        color: #8FA7B5;
      }
      .ir-upg-btn[data-equipped="true"] {
        border-color: #F59E0B;
        color: #F59E0B;
        background: rgba(245, 158, 11, 0.16);
        opacity: 1;
      }
      .ir-contract-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
      }
      .ir-contract-btn {
        pointer-events: auto;
        cursor: pointer;
        padding: 5px 6px;
        background: rgba(7, 11, 18, 0.86);
        border: 1px solid rgba(34, 211, 238, 0.22);
        color: #94A3B8;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-align: center;
        transform: skewX(-4deg);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .ir-contract-btn[data-active="true"] {
        border-color: #F59E0B;
        background: rgba(245, 158, 11, 0.18);
        color: #F8FAFC;
      }
      .ir-contract-bonus {
        color: #F59E0B;
        font-size: 12px;
      }
      .ir-mod-desc {
        font-size: 12px;
        color: #94A3B8;
        letter-spacing: 0.03em;
        margin-top: 1px;
      }
      .ir-codex-panel {
        display: none;
        flex-direction: column;
        flex: 1 1 auto;
        max-height: 460px;
        overflow-y: auto;
        gap: 5px;
        padding: 7px 9px;
        background: rgba(7, 11, 18, 0.92);
        border: 1px solid rgba(34, 211, 238, 0.30);
      }
      .ir-codex-pager {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        color: #94A3B8;
      }
      .ir-ice-pill {
        padding: 2px 7px;
        background: rgba(15, 23, 42, 0.88);
        border: 1px solid rgba(34, 211, 238, 0.42);
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: #22D3EE;
      }
      .ir-ice-pill[data-state="RELAYED TURN"] { border-color: #F59E0B; color: #F59E0B; }
      .ir-ice-pill[data-state="OFFLINE"] { border-color: rgba(148,163,184,0.3); color: #94A3B8; }
      .ir-turn-drawer {
        display: none;
        flex-direction: column;
        gap: 5px;
        padding: 7px 9px;
        background: rgba(7, 11, 18, 0.90);
        border: 1px solid rgba(34, 211, 238, 0.24);
      }
      .ir-turn-input {
        pointer-events: auto;
        width: 100%;
        box-sizing: border-box;
        padding: 6px 8px;
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(34, 211, 238, 0.32);
        color: #E2F1F8;
        font-family: 'Chakra Petch', sans-serif;
        font-size: 12px;
        outline: none;
      }
      .ir-opt-scroll {
        max-height: 360px;
        overflow-y: auto;
        overflow-x: hidden;
        padding-right: 4px;
        scrollbar-width: thin;
        scrollbar-color: rgba(34, 211, 238, 0.45) rgba(7, 11, 18, 0.4);
      }
      .ir-slider-card {
        background: rgba(7, 11, 18, 0.88);
        border: 1px solid rgba(34, 211, 238, 0.30);
        border-left: 3px solid #22D3EE;
        padding: 7px 10px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ir-slider-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        color: #E2F1F8;
      }
      .ir-slider-controls {
        display: grid;
        grid-template-columns: 26px 1fr 26px;
        gap: 6px;
        align-items: center;
      }
      .ir-step-btn {
        pointer-events: auto;
        cursor: pointer;
        width: 26px;
        height: 24px;
        padding: 0;
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(34, 211, 238, 0.40);
        color: #22D3EE;
        font-family: 'Orbitron', sans-serif;
        font-size: 13px;
        font-weight: 700;
        line-height: 1;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ir-step-btn:hover {
        background: rgba(34, 211, 238, 0.18);
        border-color: #22D3EE;
      }
      .ir-range {
        pointer-events: auto;
        cursor: pointer;
        width: 100%;
        height: 6px;
        margin: 0;
        accent-color: #22D3EE;
      }
      .ir-dossier-card {
        padding: 7px 9px;
        background: rgba(245, 158, 11, 0.10);
        border: 1px solid rgba(245, 158, 11, 0.35);
        border-left: 3px solid #F59E0B;
      }
      .ir-codex-entry {
        padding: 6px 8px;
        background: rgba(15, 23, 42, 0.65);
        border-left: 2px solid #22D3EE;
      }
      .ir-codex-entry[data-locked="true"] {
        border-left-color: #475569;
        opacity: 0.55;
      }
      .ir-codex-title {
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        color: #22D3EE;
        margin-bottom: 3px;
      }
      .ir-codex-text {
        font-size: 12px;
        line-height: 1.35;
        color: #CBD5E1;
      }
      .ir-mode-toggle {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
      }
      .ir-seg-btn {
        pointer-events: auto;
        cursor: pointer;
        padding: 9px 10px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(255, 255, 255, 0.18);
        color: #94A3B8;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        transform: skewX(-4deg);
      }
      .ir-seg-btn[data-active="true"] {
        border-color: #22D3EE;
        background: rgba(34, 211, 238, 0.22);
        color: #F8FAFC;
      }
      .ir-code-row {
        display: grid;
        grid-template-columns: 1fr 96px;
        gap: 8px;
      }
      .ir-code-input {
        pointer-events: auto;
        width: 100%;
        box-sizing: border-box;
        padding: 10px 12px;
        background: rgba(7, 11, 18, 0.94);
        border: 1px solid #22D3EE;
        color: #F8FAFC;
        font-family: 'Orbitron', sans-serif;
        font-size: 18px;
        font-weight: 900;
        letter-spacing: 0.28em;
        text-transform: uppercase;
        text-align: center;
        outline: none;
        clip-path: polygon(0% 0%, calc(100% - 10px) 0%, 100% 10px, 100% 100%, 10px 100%, 0% calc(100% - 10px));
      }
      .ir-code-badge {
        padding: 10px 14px;
        background: rgba(7, 11, 18, 0.90);
        border: 1px solid #F59E0B;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-family: 'Orbitron', sans-serif;
        font-size: 20px;
        font-weight: 900;
        letter-spacing: 0.22em;
        color: #F59E0B;
        transform: skewX(-4deg);
      }
      .ir-roster-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 8px 10px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.20);
      }
      .ir-roster-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.06em;
        padding: 3px 4px;
      }
      .ir-tab-bar {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
      }
      .ir-controls-grid {
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 10px 12px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.22);
      }
      .ir-ctrl-row {
        display: flex;
        justify-content: space-between;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.06em;
      }
      .ir-ctrl-key {
        color: #22D3EE;
        font-family: 'Orbitron', sans-serif;
      }

      /* =====================================================================
         STRICT <= 18% COVERAGE CORNER GAMEPLAY HUD (0 CENTER BOXES, <= 28 WORDS)
         ===================================================================== */
      .ir-hud {
        position: fixed;
        inset: 0;
        pointer-events: none;
      }
      /* Top-edge 180-deg Hydrophone Bearing Strip */
      .ir-hydrophone {
        position: fixed;
        top: 10px;
        left: 50%;
        transform: translateX(-50%);
        width: min(340px, 56vw);
        height: 32px;
        background: rgba(7, 11, 18, 0.78);
        border: 1px solid rgba(34, 211, 238, 0.30);
        clip-path: polygon(10px 0%, calc(100% - 10px) 0%, 100% 100%, 0% 100%);
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .ir-hydrophone svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      .ir-hdg-readout {
        position: absolute;
        bottom: 1px;
        left: 50%;
        transform: translateX(-50%);
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: #22D3EE;
        background: rgba(7, 11, 18, 0.88);
        padding: 0 5px;
      }

      /* Bottom-left Chamfered Hull + Delayed Lag-Damage Trail + Capacitor + Salvage */
      .ir-vitals-cluster {
        position: fixed;
        bottom: 16px;
        left: 18px;
        width: min(244px, 44vw);
        display: flex;
        flex-direction: column;
        gap: 5px;
        transform: skewX(-4deg);
      }
      .ir-score-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        padding: 2px 8px;
        background: rgba(4, 12, 24, 0.78);
        border: 1px solid rgba(34, 211, 238, 0.28);
        border-radius: 2px;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-shadow: 0 2px 6px rgba(0, 0, 0, 0.9);
      }
      .ir-score-alpha { color: #22D3EE; }
      .ir-score-bravo { color: #F59E0B; font-size: 12px; }
      .ir-cargo-tag {
        color: #FBBF24;
        font-size: 12px;
        letter-spacing: 0.06em;
      }
      .ir-reinforce-pips {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        vertical-align: middle;
      }
      .ir-vitals-subrow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 12px;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        text-shadow: 0 2px 6px rgba(0, 0, 0, 0.9);
      }
      .ir-net-tag { color: #94A3B8; font-size: 12px; }

      /* Slim Contextual Boss Bar (hidden unless bossHud active; anchored below compass with dark chamfered glass backing) */
      .ir-boss-bar {
        display: none;
        position: fixed;
        top: 52px;
        left: 50%;
        transform: translateX(-50%) skewX(-4deg);
        width: min(316px, 52vw);
        pointer-events: none;
        flex-direction: column;
        gap: 3px;
      }
      .ir-boss-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 3px 9px;
        background: rgba(5, 16, 28, 0.82);
        border: 1px solid rgba(239, 68, 68, 0.38);
        border-left: 2px solid #EF4444;
        clip-path: polygon(0% 0%, calc(100% - 7px) 0%, 100% 7px, 100% 100%, 7px 100%, 0% calc(100% - 7px));
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 900;
        letter-spacing: 0.14em;
        color: #FCA5A5;
        text-shadow: 0 1px 4px rgba(0, 0, 0, 0.92);
      }
      .ir-boss-vortex {
        color: #F59E0B;
        animation: irPulseVortex 0.65s ease-in-out infinite alternate;
      }
      @keyframes irPulseVortex {
        from { opacity: 0.55; }
        to { opacity: 1.0; }
      }
      .ir-boss-track {
        display: flex;
        gap: 3px;
        height: 8px;
        background: rgba(7, 11, 18, 0.82);
        border: 1px solid rgba(239, 68, 68, 0.50);
        padding: 1px;
      }
      .ir-boss-seg {
        position: relative;
        height: 100%;
        background: rgba(255, 255, 255, 0.08);
        overflow: hidden;
      }
      .ir-boss-seg-fill {
        position: absolute;
        inset: 0;
        width: 100%;
        background: linear-gradient(90deg, #991B1B, #EF4444, #FB7185);
        transition: width 90ms linear;
      }

      /* Thin-Line 3D-to-Screen SVG World Markers (transparent, <= 4 markers, <= 2-word tags) */
      .ir-world-markers {
        display: none;
        position: fixed;
        inset: 0;
        pointer-events: none;
        background: transparent;
      }
      .ir-wmarker {
        display: none;
        position: fixed;
        width: 44px;
        height: 44px;
        transform: translate(-50%, -50%);
        pointer-events: none;
        background: transparent;
      }
      .ir-wmarker svg {
        display: block;
        width: 44px;
        height: 44px;
        background: transparent;
      }
      .ir-wmarker-lbl {
        position: absolute;
        top: 44px;
        left: 50%;
        transform: translateX(-50%);
        white-space: nowrap;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        color: #E2F1F8;
        text-shadow: 0 1px 4px rgba(0, 0, 0, 0.96);
        background: transparent;
      }
      .ir-hull-shell {
        position: relative;
        height: 13px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.35);
        clip-path: polygon(0% 0%, calc(100% - 8px) 0%, 100% 8px, 100% 100%, 8px 100%, 0% calc(100% - 8px));
        overflow: hidden;
      }
      .ir-hull-trail {
        position: absolute;
        inset: 0;
        width: 100%;
        background: #F5E6C8;
        transition: width 260ms cubic-bezier(0.22, 1, 0.36, 1) 150ms;
      }
      .ir-hull-fill {
        position: absolute;
        inset: 0;
        width: 100%;
        background: linear-gradient(90deg, #0891B2 0%, #22D3EE 75%, #A5F3FC 100%);
        transition: width 80ms linear;
      }
      .ir-hull-shell {
        position: relative;
        height: 12px;
        background: rgba(13, 10, 18, 0.86);
        border: 1px solid rgba(242, 239, 233, 0.28);
        overflow: hidden;
      }
      .ir-hull-shell::after {
        content: '';
        position: absolute;
        inset: 0;
        pointer-events: none;
        background: repeating-linear-gradient(90deg, transparent 0 calc(25% - 1px), rgba(13, 10, 18, 0.68) calc(25% - 1px) 25%);
      }
      .ir-hull-fill[data-low="true"] {
        background: linear-gradient(90deg, #991B1B 0%, #EF4444 80%, #FCA5A5 100%);
      }
      .ir-cap-shell {
        position: relative;
        height: 7px;
        width: 86%;
        background: rgba(13, 10, 18, 0.86);
        border: 1px solid rgba(245, 158, 11, 0.34);
        overflow: hidden;
      }
      .ir-cap-fill {
        position: absolute;
        inset: 0;
        width: 100%;
        background: linear-gradient(90deg, #D97706 0%, #F59E0B 70%, #FDE68A 100%);
        transition: width 70ms linear;
      }

      /* Right-edge Slim Vertical Depth / Crush Pressure Altimeter */
      .ir-depth-rail {
        position: fixed;
        right: 14px;
        top: 50%;
        transform: translateY(-50%);
        width: 44px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
      }
      .ir-depth-track {
        position: relative;
        width: 8px;
        height: 142px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.30);
      }
      .ir-depth-fill {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 12%;
        background: #22D3EE;
        transition: height 90ms linear, background 160ms ease;
      }
      .ir-depth-limit {
        position: absolute;
        left: -4px;
        right: -4px;
        height: 2px;
        background: #F59E0B;
        top: 72%;
      }
      .ir-depth-val {
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.05em;
        color: #22D3EE;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.25);
        padding: 2px 5px;
      }
      .ir-depth-val[data-state="warn"] {
        color: #F59E0B;
        border-color: #F59E0B;
      }
      .ir-depth-val[data-state="crush"] {
        color: #EF4444;
        border-color: #EF4444;
      }

      /* Bottom-right 4 Inline SVG Skill Icons with Radial Cooldown Overlay */
      .ir-skills {
        position: fixed;
        bottom: 16px;
        right: 18px;
        display: flex;
        gap: 7px;
      }
      .ir-skill-slot {
        position: relative;
        width: 46px;
        height: 46px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.32);
        clip-path: polygon(0% 0%, calc(100% - 9px) 0%, 100% 9px, 100% 100%, 9px 100%, 0% calc(100% - 9px));
        display: flex;
        align-items: center;
        justify-content: center;
        color: #E2F1F8;
      }
      .ir-skill-key {
        position: absolute;
        bottom: 2px;
        right: 4px;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        color: #F59E0B;
      }
      .ir-skill-cd {
        position: absolute;
        inset: 0;
        display: none;
        align-items: center;
        justify-content: center;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 900;
        color: #F8FAFC;
        background: conic-gradient(rgba(7, 11, 18, 0.90) var(--cd-deg, 0deg), rgba(7, 11, 18, 0.58) 0deg);
        text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
      }

      /* Central Thin-Line SVG Lock-On Diamond + Curved Hull Resonance Stagger Arc (Zero Opaque Center Box!) */
      .ir-lock-reticle {
        position: fixed;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        width: 64px;
        height: 64px;
        opacity: 0;
        pointer-events: none;
        background: transparent;
        transition: opacity 0.12s ease;
      }

      /* Transparent Center Aim Crosshair + Dynamic Hitmarker (zero opaque center box) */
      .ir-aim-reticle {
        position: fixed;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        width: 40px;
        height: 40px;
        pointer-events: none;
        background: transparent;
        opacity: 0.72;
        transition: transform 0.08s ease;
      }
      .ir-aim-reticle[data-recoil="true"] {
        transform: translate(-50%, -50%) scale(1.22);
      }

      /* Pooled Floating World-to-Screen Damage & Status Chips (zero GC, transparent) */
      .ir-dmg-layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
        background: transparent;
        overflow: hidden;
      }
      .ir-dmg-chip {
        position: fixed;
        left: 0;
        top: 0;
        opacity: 0;
        pointer-events: none;
        background: transparent;
        font-family: 'Orbitron', sans-serif;
        font-size: 13px;
        font-weight: 900;
        letter-spacing: 0.06em;
        color: #F8FAFC;
        text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
        transform: translate(-50%, -50%);
        will-change: transform, opacity;
      }
      .ir-dmg-chip[data-crit="true"] {
        font-size: 16px;
        color: #FBBF24;
      }

      /* Subtle Directional Hit & Crush-Pressure Edge Vignette (mounted on full viewport root, never clipped by 16:9 safezone!) */
      .ir-hit-vignette {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        pointer-events: none;
        z-index: 18;
        opacity: 0;
        background: radial-gradient(ellipse at center, transparent 58%, rgba(239, 68, 68, 0.55) 100%);
        transition: opacity 0.16s ease;
      }

      /* Campaign Operation Strip, Livery Swatches, Pilot Rank & Debrief Grade */
      .ir-title-op {
        pointer-events: auto;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 7px 14px;
        background: rgba(7, 11, 18, 0.78);
        border: 1px solid rgba(34, 211, 238, 0.34);
        border-left: 3px solid #22D3EE;
        color: #E0F2FE;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.10em;
        transform: skewX(-4deg);
        margin-bottom: 2px;
      }
      .ir-title-op:hover {
        border-color: #F59E0B;
        color: #F8FAFC;
      }
      .ir-op-strip {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 4px;
      }
      .ir-op-btn {
        pointer-events: auto;
        cursor: pointer;
        padding: 5px 2px;
        background: rgba(7, 11, 18, 0.86);
        border: 1px solid rgba(34, 211, 238, 0.22);
        color: #94A3B8;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-align: center;
        transform: skewX(-4deg);
      }
      .ir-op-btn[data-active="true"] {
        border-color: #22D3EE;
        background: rgba(34, 211, 238, 0.22);
        color: #F8FAFC;
      }
      .ir-op-sub {
        font-size: 12px;
        color: #94A3B8;
        letter-spacing: 0.04em;
        display: flex;
        justify-content: space-between;
        gap: 8px;
      }
      .ir-livery-row {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 5px;
      }
      .ir-livery-btn {
        pointer-events: auto;
        cursor: pointer;
        padding: 5px 4px;
        background: rgba(7, 11, 18, 0.86);
        border: 1px solid rgba(255, 255, 255, 0.16);
        color: #CBD5E1;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.04em;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        transform: skewX(-4deg);
      }
      .ir-livery-btn[data-active="true"] {
        border-color: #F59E0B;
        color: #F8FAFC;
        background: rgba(245, 158, 11, 0.16);
      }
      .ir-livery-dot {
        width: 11px;
        height: 11px;
        border-radius: 2px;
        border: 1px solid rgba(255, 255, 255, 0.35);
        flex-shrink: 0;
      }
      .ir-rank-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.10em;
        color: #38BDF8;
      }
      .ir-grade-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .ir-grade-medal {
        width: 58px;
        height: 58px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: 'Orbitron', sans-serif;
        font-size: 34px;
        font-weight: 900;
        color: #FDE68A;
        background: rgba(7, 11, 18, 0.92);
        border: 2px solid #F59E0B;
        box-shadow: 0 0 22px rgba(245, 158, 11, 0.35);
        transform: skewX(-6deg);
        flex-shrink: 0;
      }
      .ir-grade-medal[data-grade="S"] { color: #FEF08A; border-color: #FBBF24; box-shadow: 0 0 26px rgba(251, 191, 36, 0.50); }
      .ir-grade-medal[data-grade="A"] { color: #67E8F9; border-color: #22D3EE; box-shadow: 0 0 20px rgba(34, 211, 238, 0.35); }
      .ir-grade-medal[data-grade="B"] { color: #E2E8F0; border-color: #94A3B8; }
      .ir-grade-medal[data-grade="C"] { color: #FCA5A5; border-color: #EF4444; }

      /* Auto-fading Contextual Prompt & Handler Vane Radio Callout (shared single slot, <= 5 words) */
      .ir-ctx-prompt {
        position: fixed;
        bottom: 64px;
        left: 50%;
        transform: translateX(-50%) skewX(-4deg);
        padding: 5px 14px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid #F59E0B;
        color: #F8FAFC;
        font-family: 'Orbitron', sans-serif;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.12em;
        opacity: 0;
        transition: opacity 0.18s ease;
        pointer-events: none;
      }
      .ir-ctx-prompt[data-kind="radio"] {
        border-color: #22D3EE;
        color: #E0F2FE;
      }

      /* Optional FPS Overlay (OFF by default in player mode; top-right so zero overlap with top-left guidance pill) */
      .ir-fps-pill {
        display: none;
        position: fixed;
        top: 10px;
        right: 14px;
        padding: 3px 8px;
        background: rgba(7, 11, 18, 0.78);
        border: 1px solid rgba(34, 211, 238, 0.25);
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        color: #94A3B8;
      }
    `;
    document.head.appendChild(style);
  }
  injectV3MenuStyles(document);
  injectV3HudStyles(document);
  injectV5HudPolishStyles(document);

  // Root container
  const root = document.createElement('div');
  root.id = 'ironreef-ui-root';
  root.className = 'ir-ui-root';

  // -------------------------------------------------------------------------
  // 1. Gameplay HUD (<= 18% coverage, <= 28 words, 0 center opaque boxes)
  // -------------------------------------------------------------------------
  const hudEl = document.createElement('div');
  hudEl.id = 'ironreef-hud';
  hudEl.className = 'ir-hud';
  hudEl.style.display = 'none';
  hudEl.innerHTML = `
    <div class="ir-fps-pill" id="ir-fps-pill">60 FPS</div>
    <div class="ir-hydrophone" id="ir-hydrophone">
      <svg viewBox="0 0 340 32" preserveAspectRatio="none">
        <line x1="0" y1="29" x2="340" y2="29" stroke="rgba(34,211,238,0.28)" stroke-width="1" />
        <g id="ir-hydro-ticks" style="display:none;"></g>
        <g id="ir-hydro-blips"></g>
        <polygon points="170,1 166,6 174,6" fill="#F59E0B" />
      </svg>
      <span class="ir-hdg-readout" id="ir-hdg-val">000</span>
    </div>

    <div class="ir-boss-bar" id="ir-boss-bar">
      <div class="ir-boss-head">
        <span id="ir-boss-name">CHARYBDIS</span>
        <span class="ir-boss-vortex" id="ir-boss-vortex" style="display:none;">VORTEX</span>
      </div>
      <div class="ir-boss-track">
        <div class="ir-boss-seg" style="flex:30;"><div class="ir-boss-seg-fill" id="ir-boss-seg-0"></div></div>
        <div class="ir-boss-seg" style="flex:35;"><div class="ir-boss-seg-fill" id="ir-boss-seg-1"></div></div>
        <div class="ir-boss-seg" style="flex:35;"><div class="ir-boss-seg-fill" id="ir-boss-seg-2"></div></div>
      </div>
    </div>

    <div class="ir-world-markers" id="ir-world-markers">
      ${[0, 1, 2, 3]
        .map(
          (idx) => `
        <div class="ir-wmarker" id="ir-wmarker-${idx}">
          <svg viewBox="0 0 44 44" width="44" height="44" fill="none">
            <circle cx="22" cy="22" r="18" stroke="rgba(255,255,255,0.20)" stroke-width="1.6" />
            <circle class="ir-wm-arc" cx="22" cy="22" r="18" stroke="#22D3EE" stroke-width="2.2" stroke-dasharray="0 114" stroke-linecap="butt" transform="rotate(-90 22 22)" />
            <polygon class="ir-wm-dot" points="22,18 26,22 22,26 18,22" fill="#22D3EE" />
          </svg>
          <span class="ir-wmarker-lbl"></span>
        </div>
      `
        )
        .join('')}
    </div>

    <div class="ir-vitals-cluster" id="ir-vitals">
      <div class="ir-score-row">
        <span class="ir-score-alpha" id="ir-score-alpha">VITALS · 0 CR</span>
        <span class="ir-score-bravo" id="ir-score-bravo" style="display:none;">BRV 0</span>
        <span class="ir-net-tag" id="ir-net-tag"></span>
      </div>
      <div class="ir-vitals-subrow">
        <span class="ir-cargo-tag" id="ir-cargo-val" style="display:none;">+0</span>
        <span class="ir-reinforce-pips" id="ir-reinforce-pips" aria-label="Reinforcements"></span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;width:100%;">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#22D3EE" stroke-width="2.2" aria-hidden="true" style="flex-shrink:0;"><path d="M12 3l7 3.5V12c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6.5L12 3z"/></svg>
        <div class="ir-hull-shell" style="flex:1;">
          <div class="ir-hull-trail" id="ir-hull-trail"></div>
          <div class="ir-hull-fill" id="ir-hull-fill"></div>
        </div>
        <span id="ir-hull-num" style="font-family:Orbitron,sans-serif;font-size:12px;font-weight:700;color:#E2F1F8;font-variant-numeric:tabular-nums;min-width:36px;text-align:right;">1000</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;width:100%;">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" stroke-width="2.2" aria-hidden="true" style="flex-shrink:0;"><polygon points="13,2 5,13 11,13 10,22 19,10 13,10"/></svg>
        <div class="ir-cap-shell" style="flex:0.86;">
          <div class="ir-cap-fill" id="ir-cap-fill"></div>
        </div>
        <span id="ir-cap-num" style="font-family:Orbitron,sans-serif;font-size:12px;font-weight:700;color:#FDE68A;font-variant-numeric:tabular-nums;min-width:36px;text-align:right;">100%</span>
      </div>
    </div>

    <div class="ir-depth-rail" id="ir-depth-rail">
      ${buildShelfRelicRailHtml()}
    </div>

    <div class="ir-dmg-layer" id="ir-dmg-layer"></div>
    <div class="ir-aim-reticle aaa-reticle" id="ir-aim-reticle" data-hud-reticle="true">
      ${buildV3AimReticleHtml()}
    </div>

    <div class="ir-lock-reticle aaa-reticle" id="ir-lock-reticle" data-hud-reticle="true">
      ${buildV3LockReticleHtml()}
    </div>

    <div class="ir-divebell-prompt" id="ir-divebell-prompt"></div>
    <div class="ir-ctx-prompt" id="ir-ctx-prompt"></div>

    <div class="ir-skills" id="ir-skills">
      ${buildCore6AbilityDockHtml()}
    </div>
  `;
  const safezoneHost = typeof document !== 'undefined' ? document.getElementById('hud-safezone') : null;
  if (safezoneHost) safezoneHost.appendChild(hudEl);
  else root.appendChild(hudEl);
  // Mount full-viewport damage vignette directly on body/root so 32:9 ultrawide has zero vertical seams at x=1280/3840
  const hitVignetteEl = typeof document !== 'undefined' ? document.createElement('div') : null;
  if (hitVignetteEl) {
    hitVignetteEl.className = 'ir-hit-vignette';
    hitVignetteEl.id = 'ir-hit-vignette';
    (typeof document !== 'undefined' && document.body ? document.body : root).appendChild(hitVignetteEl);
  }
  const v3HudCtrl = createV3HudReticleController({ hudEl, rootEl: root });

  // Build static hydrophone compass ticks once
  const ticksGroup = hudEl.querySelector('#ir-hydro-ticks');
  let ticksSvg = '';
  for (let x = 14; x <= 326; x += 16) {
    const major = (x - 14) % 64 === 0;
    ticksSvg += `<line x1="${x}" y1="${major ? 14 : 20}" x2="${x}" y2="26" />`;
  }
  ticksGroup.innerHTML = ticksSvg;

  // -------------------------------------------------------------------------
  // 2. Title Bathysphere Glass-Blade Command Dock (v3_menu_dock.mjs)
  // -------------------------------------------------------------------------
  const titleBlade = document.createElement('div');
  titleBlade.id = 'ir-blade-title';
  titleBlade.className = 'ir-blade-overlay';
  root.appendChild(titleBlade);
  let titleDock = null;

  // -------------------------------------------------------------------------
  // 3. MECH BAY Blade (3 Painted 256x256 Portraits + Persistent Salvage Tech)
  // -------------------------------------------------------------------------
  const mechBlade = document.createElement('div');
  mechBlade.id = 'ir-blade-mechbay';
  mechBlade.className = 'ir-blade-overlay';
  mechBlade.style.display = 'none';
  mechBlade.innerHTML = `
    <div class="ir-blade-col ir-bay-shell ir-drawer-glass">
      <div class="ir-rank-strip">
        <span id="ir-pilot-rank">RANK I · REEF DIVER</span>
        <span style="color:#F59E0B;" id="ir-salvage-bank">SALVAGE 450</span>
      </div>
      <div class="ir-subtitle" id="ir-mech-title" style="font-size:18px;margin-bottom:0;">PELAGIC-01 BREAKER</div>
      <div class="ir-op-strip" id="ir-op-strip"></div>
      <div class="ir-op-sub" id="ir-op-sub"><span>OP 01 · REEF RECLAMATION</span><span style="color:#22D3EE;">TARGET 1800</span></div>
      <div class="ir-bay-scroll" id="ir-bay-scroll">
        <div id="ir-bay-loadout" style="display:flex;flex-direction:column;gap:5px;">
          <div class="ir-mech-grid" id="ir-mech-grid">
            ${MECH_ROSTER_LIST.map(
              (m) => `
              <div class="ir-mech-card" data-frame="${m.id}" data-active="${m.id === profile.selectedFrameId}">
                <img src="${m.portraitUrl}" alt="${m.displayName}" />
                <div class="ir-mech-card-lbl">${m.displayName}</div>
              </div>
            `
            ).join('')}
          </div>
          <div class="ir-livery-row" id="ir-livery-row"></div>
          <div class="ir-plate ir-stat-panel">
            <div class="ir-plate-inner" style="display:flex;flex-direction:column;gap:4px;">
              <div class="ir-stat-row"><span>HULL</span><div class="ir-stat-track"><div class="ir-stat-fill" id="ir-st-0"></div></div><span id="ir-stv-0">76</span></div>
              <div class="ir-stat-row"><span>THRUST</span><div class="ir-stat-track"><div class="ir-stat-fill" id="ir-st-1"></div></div><span id="ir-stv-1">84</span></div>
              <div class="ir-stat-row"><span>DEPTH</span><div class="ir-stat-track"><div class="ir-stat-fill" id="ir-st-2"></div></div><span id="ir-stv-2">68</span></div>
            </div>
          </div>
          <div class="ir-upgrade-list" id="ir-upgrade-list"></div>
          <div id="ir-frame-mod-row" style="display:flex;flex-direction:column;gap:4px;"></div>
          <div class="ir-kicker" style="font-size:12px;margin-top:0;">EXPEDITION CONTRACT</div>
          <div class="ir-contract-grid" id="ir-contract-grid"></div>
        </div>
        <div class="ir-codex-panel" id="ir-codex-panel"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 98px 74px;gap:6px;padding-top:2px;">
        <button class="ir-btn ir-btn-sm" data-primary="true" id="ir-bay-dive" style="padding:9px 12px;"><span>DEPLOY</span><span>&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-bay-codex-btn" style="justify-content:center;padding:9px 8px;">CODEX</button>
        <button class="ir-btn ir-btn-sm" id="ir-bay-back" style="justify-content:center;padding:9px 8px;">&lt;</button>
      </div>
    </div>
  `;
  root.appendChild(mechBlade);

  // -------------------------------------------------------------------------
  // 4. ONLINE ROOM Blade (CO-OP PvE | 2v2 PvPvE, HOST & COPY, 4-Char JOIN, Roster)
  // -------------------------------------------------------------------------
  const onlineBlade = document.createElement('div');
  onlineBlade.id = 'ir-blade-online';
  onlineBlade.className = 'ir-blade-overlay';
  onlineBlade.style.display = 'none';
  onlineBlade.innerHTML = `
    <div class="ir-blade-col ir-drawer-glass">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span class="ir-kicker">SERVERLESS P2P LINK</span>
        <div style="display:flex;align-items:center;gap:5px;">
          <span class="ir-ice-pill" id="ir-ice-status-pill" data-state="OFFLINE">OFFLINE</span>
          <span class="ir-kicker" id="ir-room-transport-tag" style="display:none;color:#94A3B8;font-size:12px;">OFFLINE</span>
        </div>
      </div>
      <div class="ir-subtitle">ONLINE ROOM</div>
      <div class="ir-mode-toggle">
        <button class="ir-seg-btn" id="ir-mode-coop" data-active="true">CO-OP PvE</button>
        <button class="ir-seg-btn" id="ir-mode-pvpve" data-active="false">2v2 PvPvE</button>
        <button class="ir-seg-btn" id="ir-mode-raid" data-active="false">4P APEX RAID</button>
      </div>
      <button class="ir-btn" data-primary="true" id="ir-host-copy-btn"><span>HOST &amp; COPY</span><span>+</span></button>
      <div class="ir-code-badge" id="ir-room-code-badge" style="display:none;">
        <span id="ir-room-code-text">----</span>
        <span id="ir-room-ping-badge" style="font-size:12px;letter-spacing:0.1em;color:#22D3EE;">HOST</span>
      </div>
      <button class="ir-btn ir-btn-sm" id="ir-copy-invite-btn" style="display:none;"><span>COPY INVITE LINK</span><span>URL</span></button>
      <div class="ir-code-row">
        <input class="ir-code-input" id="ir-join-input" maxlength="4" placeholder="CODE" autocomplete="off" spellcheck="false" />
        <button class="ir-btn ir-btn-sm" id="ir-join-btn" style="justify-content:center;">JOIN</button>
      </div>
      <button class="ir-btn ir-btn-sm" id="ir-turn-toggle-btn"><span>TURN RELAY CONFIG</span><span>+</span></button>
      <div class="ir-turn-drawer" id="ir-turn-drawer">
        <input class="ir-turn-input" id="ir-turn-url" placeholder="turn:relay.example.com:3478" autocomplete="off" spellcheck="false" />
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;">
          <input class="ir-turn-input" id="ir-turn-user" placeholder="USERNAME" autocomplete="off" spellcheck="false" />
          <input class="ir-turn-input" id="ir-turn-cred" type="password" placeholder="CREDENTIAL" autocomplete="off" />
        </div>
        <button class="ir-btn ir-btn-sm" id="ir-turn-save-btn" style="justify-content:center;padding:6px 10px;">SAVE TURN RELAY</button>
      </div>
      <div class="ir-roster-list" id="ir-roster-list">
        <div class="ir-roster-item"><span style="color:#22D3EE;">YOU · PELAGIC-01</span><span style="color:#94A3B8;">READY</span></div>
      </div>
      <button class="ir-btn" data-primary="true" id="ir-online-launch" style="display:none;"><span>LAUNCH SQUAD</span><span>&gt;</span></button>
      <button class="ir-btn ir-btn-sm" id="ir-online-back"><span>BACK</span><span>&lt;</span></button>
    </div>
  `;
  root.appendChild(onlineBlade);

  // -------------------------------------------------------------------------
  // 5. Esc Tabbed Pause / Controls / Accessibility Blade
  // -------------------------------------------------------------------------
  const pauseBlade = document.createElement('div');
  pauseBlade.id = 'ir-blade-pause';
  pauseBlade.className = 'ir-blade-overlay';
  pauseBlade.style.display = 'none';
  pauseBlade.innerHTML = `
    <div class="ir-blade-col ir-drawer-glass">
      <div class="ir-kicker">SYSTEM TERMINAL</div>
      <div class="ir-subtitle">OPTIONS</div>
      <div class="ir-tab-bar">
        <button class="ir-seg-btn" data-ptab="SYSTEM" data-active="true">SYSTEM</button>
        <button class="ir-seg-btn" data-ptab="CONTROLS" data-active="false">CONTROLS</button>
        <button class="ir-seg-btn" data-ptab="ACCESS" data-active="false">ACCESS</button>
      </div>
      <div id="ir-ptab-system" class="ir-opt-scroll" style="display:flex;flex-direction:column;gap:7px;">
        <button class="ir-btn ir-btn-sm" id="ir-opt-quality"><span>QUALITY: AUTO</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <div class="ir-slider-card" id="ir-opt-sens-card">
          <div class="ir-slider-head">
            <span>MOUSE SENSITIVITY</span>
            <span id="ir-opt-sens-val" style="color:#22D3EE;">1.00X</span>
          </div>
          <div class="ir-slider-controls">
            <button type="button" class="ir-step-btn" id="ir-opt-sens-dec" aria-label="Decrease Mouse Sensitivity">-</button>
            <input type="range" class="ir-range" id="ir-opt-sens-slider" min="0.10" max="2.50" step="0.05" value="1.00" aria-label="Mouse Sensitivity" />
            <button type="button" class="ir-step-btn" id="ir-opt-sens-inc" aria-label="Increase Mouse Sensitivity">+</button>
          </div>
        </div>
        <button class="ir-btn ir-btn-sm" id="ir-opt-volume"><span>MASTER AUDIO: 85%</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-music"><span>MUSIC VOL: 72%</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-sfx"><span>SFX VOL: 90%</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-vo"><span>VO VOL: 95%</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-ui"><span>UI VOL: 75%</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-amb"><span>AMBIENCE VOL: 80%</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-mono"><span>MONO MIX: OFF</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-tinnitus"><span>TINNITUS NOTCH: OFF</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-locale"><span>LOCALE: EN-US</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-glyphs"><span>INPUT GLYPHS: AUTO</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-dynrange"><span>AUDIO RANGE: FULL CINEMA</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-fps"><span>FPS OVERLAY: OFF</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-fullscreen"><span>FULLSCREEN: OFF</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-export-save"><span>${t('options.exportSave')}</span><span>&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-import-save"><span>${t('options.importSave')}</span><span>&lt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-reset" style="border-left-color:#EF4444;"><span>RESET CAREER SAVE</span><span>!</span></button>
      </div>
      <div id="ir-ptab-controls" class="ir-controls-grid ir-opt-scroll" style="display:none;">
        ${CONTROLS_TABLE.map(
          ([act, key]) => `<div class="ir-ctrl-row"><span>${act}</span><span class="ir-ctrl-key">${key}</span></div>`
        ).join('')}
      </div>
      <div id="ir-ptab-access" class="ir-opt-scroll" style="display:none;flex-direction:column;gap:6px;">
        <button class="ir-btn ir-btn-sm" id="ir-opt-guidance"><span>MISSION GUIDANCE: ON</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-wingman"><span>SQUAD WINGMEN: SOLO</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-plock"><span>POINTER LOCK: ON</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-cb"><span>COLORBLIND: OFF</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-hivis"><span>FOG RELIEF: OFF</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-mblur"><span>MOTION BLUR: 50%</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-subs"><span>SUBTITLES: ON</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-subscale"><span>SUBTITLE SCALE: 100%</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-radar"><span>SOUND RADAR: OFF</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-rmotion"><span>REDUCED MOTION: OFF</span><span class="ir-opt-chev" aria-hidden="true">&gt;</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-rflash"><span>REDUCED FLASH: OFF</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-hudscale"><span>HUD SCALE: 100%</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-shake"><span>SHAKE: 100%</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-fov"><span>FOV: 62</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-sens"><span>AIM SENS: 1.00X</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-invert"><span>INVERT PITCH: OFF</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-radio"><span>RADIO COMMS: ON</span><span class="ir-opt-chev" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2L8.2 6L4 9.8"/></svg></span></button>
      </div>
      <button class="ir-btn" data-primary="true" id="ir-pause-resume"><span>RESUME</span><span>&gt;</span></button>
      <button class="ir-btn ir-btn-sm" id="ir-pause-title"><span>MAIN MENU</span><span>&lt;</span></button>
    </div>
  `;
  root.appendChild(pauseBlade);

  // -------------------------------------------------------------------------
  // 6. Match Complete / Extraction Result Blade
  // -------------------------------------------------------------------------
  const resultBlade = document.createElement('div');
  resultBlade.id = 'ir-blade-result';
  resultBlade.className = 'ir-blade-overlay';
  resultBlade.style.display = 'none';
  resultBlade.innerHTML = `
    <div class="ir-blade-col ir-drawer-glass">
      <div class="ir-kicker" id="ir-res-kicker">EXTRACTION COMPLETE</div>
      <div class="ir-grade-row">
        <div>
          <div class="ir-title" id="ir-res-title" style="font-size:34px;margin-bottom:2px;">VICTORY</div>
          <div class="ir-kicker" id="ir-res-op" style="color:#94A3B8;font-size:12px;">OP 01 · REEF RECLAMATION</div>
        </div>
        <div class="ir-grade-medal" id="ir-res-grade" data-grade="A">A</div>
      </div>
      <div class="ir-plate ir-stat-panel">
        <div class="ir-plate-inner" style="display:flex;flex-direction:column;gap:6px;">
          <div class="ir-ctrl-row"><span>SALVAGE BANKED</span><span class="ir-ctrl-key" id="ir-res-salvage">+0</span></div>
          <div class="ir-ctrl-row"><span>CONTRACT BONUS</span><span class="ir-ctrl-key" id="ir-res-bonus">+0</span></div>
          <div class="ir-ctrl-row"><span>KILLS / BREACH RIPS</span><span class="ir-ctrl-key" id="ir-res-rips">0 / 0</span></div>
          <div class="ir-ctrl-row"><span>GRAZES / MAX DEPTH</span><span class="ir-ctrl-key" id="ir-res-depth">0 / 0M</span></div>
          <div class="ir-ctrl-row"><span>PILOT RANK</span><span class="ir-ctrl-key" id="ir-res-rank" style="color:#F59E0B;">RANK I</span></div>
          <div class="ir-stat-track" style="height:5px;"><div class="ir-stat-fill" id="ir-res-xp-fill" style="width:20%;"></div></div>
          <div class="ir-mod-desc" id="ir-res-codex" style="color:#67E8F9;display:none;"></div>
        </div>
      </div>
      <button class="ir-btn" data-primary="true" id="ir-res-next" style="display:none;"><span>NEXT OPERATION</span><span>&gt;</span></button>
      <button class="ir-btn" data-primary="true" id="ir-res-again"><span>DIVE AGAIN</span><span>&gt;</span></button>
      <button class="ir-btn ir-btn-sm" id="ir-res-bay"><span>MECH BAY</span><span>&gt;</span></button>
    </div>
  `;
  root.appendChild(resultBlade);

  document.body.appendChild(root);

  // -------------------------------------------------------------------------
  // Internal State Updaters
  // -------------------------------------------------------------------------

  // Zero-GC pool of 14 floating world-to-screen damage & status chips
  const dmgLayerEl = hudEl.querySelector('#ir-dmg-layer');
  const dmgPool = [];
  let dmgCursor = 0;
  for (let i = 0; i < 14; i++) {
    const span = document.createElement('span');
    span.className = 'ir-dmg-chip';
    dmgLayerEl.appendChild(span);
    dmgPool.push({ el: span, timer: null });
  }

  const spawnDamageNumber = ({ x, y, amount = 0, isCrit = false, label = '', color = '' } = {}) => {
    if (screen !== 'PLAYING' || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const slot = dmgPool[dmgCursor];
    dmgCursor = (dmgCursor + 1) % dmgPool.length;
    const el = slot.el;
    if (slot.timer) clearTimeout(slot.timer);
    const txt = label
      ? stripNonAsciiEmoji(label).toUpperCase().slice(0, 18)
      : `${Math.max(1, Math.round(Number(amount) || 0))}${isCrit ? '!' : ''}`;
    el.textContent = txt;
    el.dataset.crit = String(Boolean(isCrit));
    el.style.color = color || (isCrit ? '#FBBF24' : '#F8FAFC');
    const jx = (Math.random() - 0.5) * 18;
    const jy = (Math.random() - 0.5) * 10;
    el.style.transition = 'none';
    el.style.left = `${Math.round(x + jx)}px`;
    el.style.top = `${Math.round(y + jy)}px`;
    el.style.opacity = '1';
    el.style.transform = `translate(-50%, -50%) scale(${isCrit ? 1.24 : 1.0})`;
    // Trigger CSS float upward on next frame
    requestAnimationFrame(() => {
      el.style.transition = 'transform 680ms cubic-bezier(0.22,1,0.36,1), opacity 680ms ease-out';
      el.style.transform = `translate(-50%, calc(-50% - ${isCrit ? 44 : 32}px)) scale(0.92)`;
      el.style.opacity = '0';
    });
    slot.timer = setTimeout(() => {
      el.style.opacity = '0';
      el.textContent = '';
    }, 720);
  };

  const flashHitmarker = ({ isCrit = false, isKill = false } = {}) => {
    if (screen !== 'PLAYING') return;
    const hm = hudEl.querySelector('#ir-hitmarker');
    if (!hm) return;
    const stroke = isKill ? '#EF4444' : isCrit ? '#FBBF24' : '#F8FAFC';
    hm.querySelectorAll('line').forEach((ln) => ln.setAttribute('stroke', stroke));
    hm.setAttribute('opacity', '1');
    if (hitmarkerTimer) clearTimeout(hitmarkerTimer);
    hitmarkerTimer = setTimeout(() => {
      hm.setAttribute('opacity', '0');
    }, isKill ? 240 : isCrit ? 175 : 115);
  };

  const pulseCrosshairRecoil = () => {
    if (screen !== 'PLAYING') return;
    const aimEl = hudEl.querySelector('#ir-aim-reticle');
    if (!aimEl) return;
    aimEl.dataset.recoil = 'true';
    if (recoilTimer) clearTimeout(recoilTimer);
    recoilTimer = setTimeout(() => {
      aimEl.dataset.recoil = 'false';
    }, 95);
  };

  let hitVigFlashAlpha = 0;
  const flashHitVignette = (intensity = 0.65, colorRgba = 'rgba(239, 68, 68, 0.56)') => {
    if (screen !== 'PLAYING' || profile.screenShake <= 0.01) return;
    const vig = hitVignetteEl;
    if (!vig) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const scaledReq = (Number(intensity) || 0.55) * profile.screenShake;
    const check = flashGuard.tryFlash(nowMs, scaledReq);
    if (!check.allowed) return;
    hitVigFlashAlpha = Math.max(hitVigFlashAlpha, check.alpha);
    vig.style.background = `radial-gradient(ellipse at center, transparent 54%, ${colorRgba} 100%)`;
    vig.style.opacity = hitVigFlashAlpha.toFixed(2);
    if (hitVigTimer) clearTimeout(hitVigTimer);
    hitVigTimer = setTimeout(() => {
      hitVigFlashAlpha = 0;
      vig.style.opacity = '0';
    }, 240);
  };

  const getProfileSnapshot = () => ({
    ...profile,
    upgrades: { ...profile.upgrades },
    unlockedMods: { ...profile.unlockedMods },
    equippedModByFrame: { ...profile.equippedModByFrame },
    unlockedLiveries: [...profile.unlockedLiveries],
    completedOperations: [...profile.completedOperations],
    bestGrades: { ...profile.bestGrades },
    careerStats: { ...profile.careerStats },
    unlockedCodex: [...profile.unlockedCodex],
    unlockedAchievements: Array.isArray(profile.unlockedAchievements) ? [...profile.unlockedAchievements] : [],
    sinkInventory: profile.sinkInventory ? { ...profile.sinkInventory } : { repairKits: 0, relicInsurance: 0, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 },
    v8Campaign: profile.v8Campaign ? normalizeV8SaveState(profile.v8Campaign) : null,
  });

  const emitSettingsChange = () => {
    onSettingsChange(getProfileSnapshot());
  };

  const getEquippedModsForFrame = (frameId = profile.selectedFrameId) => {
    const frameMods = getFrameModules();
    const chosenId = profile.equippedModByFrame?.[frameId];
    if (chosenId && profile.unlockedMods?.[chosenId] && frameMods[chosenId]?.frameId === frameId) {
      return [chosenId];
    }
    const out = [];
    for (const mod of Object.values(frameMods)) {
      if (mod && mod.frameId === frameId && profile.unlockedMods?.[mod.id]) {
        out.push(mod.id);
        break;
      }
    }
    return out;
  };

  const getSelectedOperation = () => {
    const ops = getExpeditionOperations();
    return ops[profile.selectedOperationId] || ops.op_1_sunlit_shelf || {
      id: 'op_1_sunlit_shelf',
      code: 'OP 01',
      label: 'REEF RECLAMATION',
      mode: 'coop_pve',
      targetSalvage: 1800,
    };
  };

  const renderTitleOperationPill = () => {
    titleDock?.render?.();
  };

  let lastReinforceCount = -1;
  const renderReinforcePips = (count) => {
    const clamped = Math.max(0, Math.min(3, Math.round(count)));
    if (clamped === lastReinforceCount) return;
    lastReinforceCount = clamped;
    const pipsEl = hudEl.querySelector('#ir-reinforce-pips');
    if (!pipsEl) return;
    let html = '';
    for (let i = 0; i < 3; i++) {
      const on = i < clamped;
      html += `<svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden="true"><polygon points="6,1 11,6 6,11 1,6" fill="${on ? '#22D3EE' : 'none'}" stroke="${on ? '#A5F3FC' : 'rgba(148,163,184,0.45)'}" stroke-width="1.4" /></svg>`;
    }
    pipsEl.innerHTML = html;
  };
  renderReinforcePips(3);

  const renderMechBay = () => {
    const chosen = MECH_ROSTER_LIST.find((m) => m.id === profile.selectedFrameId) || MECH_ROSTER_LIST[0];
    const contracts = getExpeditionContracts();
    const frameMods = getFrameModules();
    const codex = getBlackBoxCodex();
    const ops = getExpeditionOperations();
    const opOrder = getOperationOrder();
    const liveries = getMechLiveries();
    const rankInfo = getPilotRankInfo(profile.totalSalvageEarned || 0);
    const activeOp = getSelectedOperation();

    const rankEl = mechBlade.querySelector('#ir-pilot-rank');
    if (rankEl) rankEl.textContent = `RANK ${rankInfo.rank} · ${rankInfo.title}`;
    mechBlade.querySelector('#ir-mech-title').textContent = `${chosen.codeName} ${chosen.displayName}`;
    mechBlade.querySelector('#ir-salvage-bank').textContent = `SALVAGE ${profile.salvageBank}`;
    mechBlade.querySelectorAll('.ir-mech-card').forEach((card) => {
      card.dataset.active = String(card.dataset.frame === chosen.id);
    });

    // Operation Strip (OP 01, OP 02, OP 03, ENDLESS, 2v2)
    const opStripEl = mechBlade.querySelector('#ir-op-strip');
    if (opStripEl && opOrder.length > 0) {
      opStripEl.innerHTML = opOrder
        .map((opId) => {
          const op = ops[opId];
          if (!op) return '';
          const active = profile.selectedOperationId === opId;
          const grade = profile.bestGrades?.[opId];
          return `<button class="ir-op-btn" data-op="${opId}" data-active="${active}">${op.code}${grade ? `·${grade}` : ''}</button>`;
        })
        .join('');
      opStripEl.querySelectorAll('.ir-op-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const opId = btn.dataset.op;
          if (!ops[opId]) return;
          profile.selectedOperationId = opId;
          selectedMode = ops[opId].mode || 'coop_pve';
          saveIronreefProfile(profile);
          onUiSound('confirm');
          renderTitleOperationPill();
          renderMechBay();
          onSelectOperation(opId);
          emitSettingsChange();
        });
      });
    }
    const opSubEl = mechBlade.querySelector('#ir-op-sub');
    if (opSubEl && activeOp) {
      const targetStr = activeOp.endless
        ? `BEST ${profile.careerStats?.endlessBestSalvage || 0}`
        : activeOp.bossRequired
          ? `BOSS + ${activeOp.targetSalvage}`
          : `TARGET ${activeOp.targetSalvage}`;
      opSubEl.innerHTML = `<span>${stripNonAsciiEmoji(activeOp.label || activeOp.title)}</span><span style="color:#22D3EE;">${targetStr}</span>`;
    }

    // 4 Live Mech Livery Swatches
    const liveryRowEl = mechBlade.querySelector('#ir-livery-row');
    if (liveryRowEl && Object.keys(liveries).length > 0) {
      liveryRowEl.innerHTML = buildLiverySwatchCardsHtml(liveries, profile.unlockedLiveries, profile.selectedLiveryId);
      liveryRowEl.querySelectorAll('.ir-livery-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const lvId = btn.dataset.livery;
          const lv = liveries[lvId];
          if (!lv) return;
          const unlocked = profile.unlockedLiveries.includes(lvId);
          if (!unlocked) {
            if (profile.salvageBank < lv.cost) return;
            profile.salvageBank -= lv.cost;
            profile.unlockedLiveries.push(lvId);
          }
          profile.selectedLiveryId = lvId;
          saveIronreefProfile(profile);
          onUiSound('confirm');
          renderMechBay();
          onSelectLivery(lvId);
          emitSettingsChange();
        });
      });
    }

    const bonusHull = profile.upgrades.pressure_hull * 5;
    const bonusThrust = profile.upgrades.cavitation_jets * 4;
    const bonusDepth = profile.upgrades.pressure_hull * 6;
    const stats = [
      Math.min(100, chosen.stats[0] + bonusHull),
      Math.min(100, chosen.stats[1] + bonusThrust),
      Math.min(100, chosen.stats[2] + bonusDepth),
    ];
    stats.forEach((v, idx) => {
      mechBlade.querySelector(`#ir-st-${idx}`).style.width = `${v}%`;
      mechBlade.querySelector(`#ir-stv-${idx}`).textContent = String(v);
    });

    const listEl = mechBlade.querySelector('#ir-upgrade-list');
    listEl.innerHTML = Object.values(SALVAGE_UPGRADES)
      .map((u) => {
        const tier = profile.upgrades[u.id] || 0;
        const cost = getUpgradeCost(u.id, tier);
        const maxed = tier >= u.maxTier;
        const canAfford = !maxed && profile.salvageBank >= cost;
        const pips = Array.from({ length: u.maxTier }, (_, i) => `<span class="ir-pip" data-on="${i < tier}"></span>`).join('');
        return `
          <div class="ir-upgrade-row">
            <div>
              <div class="ir-upgrade-name">${u.label}</div>
              <div class="ir-pips">${pips}</div>
            </div>
            <button class="ir-upg-btn" data-upg="${u.id}" ${canAfford ? '' : 'disabled'}>${maxed ? 'MAX' : `${cost}`}</button>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.ir-upg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.upg;
        const spec = SALVAGE_UPGRADES[id];
        if (!spec) return;
        const cur = profile.upgrades[id] || 0;
        const cost = getUpgradeCost(id, cur);
        if (cur >= spec.maxTier || profile.salvageBank < cost) return;
        profile.salvageBank -= cost;
        profile.upgrades[id] = cur + 1;
        saveIronreefProfile(profile);
        onUiSound('confirm');
        renderMechBay();
        onUpgradesChanged({ ...profile.upgrades }, profile.salvageBank);
      });
    });

    // Selected frame's 2 Signature Modules (buy + toggle active equip)
    const modRowEl = mechBlade.querySelector('#ir-frame-mod-row');
    const frameSigMods = Object.values(frameMods).filter((m) => m && m.frameId === chosen.id);
    if (modRowEl && frameSigMods.length > 0) {
      const equippedList = getEquippedModsForFrame(chosen.id);
      modRowEl.innerHTML = frameSigMods
        .map((sigMod, mIdx) => {
          const unlocked = !!profile.unlockedMods?.[sigMod.id];
          const equipped = equippedList.includes(sigMod.id);
          const canBuy = !unlocked && profile.salvageBank >= sigMod.cost;
          const btnText = equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : `${sigMod.cost}`;
          return `
            <div class="ir-upgrade-row">
              <div>
                <div class="ir-upgrade-name">${stripNonAsciiEmoji(sigMod.label)}</div>
                <div class="ir-mod-desc">${stripNonAsciiEmoji(sigMod.desc)}</div>
              </div>
              <button class="ir-upg-btn" ${mIdx === 0 ? 'id="ir-sigmod-btn"' : ''} data-mod="${sigMod.id}" data-equipped="${equipped}" ${unlocked || canBuy ? '' : 'disabled'}>${btnText}</button>
            </div>
          `;
        })
        .join('');
      modRowEl.querySelectorAll('[data-mod]').forEach((modBtn) => {
        modBtn.addEventListener('click', () => {
          const mId = modBtn.dataset.mod;
          const sigMod = frameMods[mId];
          if (!sigMod) return;
          if (!profile.unlockedMods[mId]) {
            if (profile.salvageBank < sigMod.cost) return;
            profile.salvageBank -= sigMod.cost;
            profile.unlockedMods[mId] = true;
          }
          profile.equippedModByFrame[chosen.id] = mId;
          saveIronreefProfile(profile);
          onUiSound('confirm');
          renderMechBay();
          onUpgradesChanged({ ...profile.upgrades }, profile.salvageBank);
        });
      });
    }

    // 3-Button Expedition Contract Selector
    const contractGrid = mechBlade.querySelector('#ir-contract-grid');
    if (contractGrid) {
      contractGrid.innerHTML = Object.values(contracts)
        .slice(0, 3)
        .map((c) => {
          const active = profile.selectedContractId === c.id;
          const shortTitle = stripNonAsciiEmoji(c.label).split(/\s+/).slice(-1)[0] || c.id.toUpperCase();
          return `
            <button class="ir-contract-btn" data-contract="${c.id}" data-active="${active}">
              <span>${shortTitle}</span>
              <span class="ir-contract-bonus">+${c.bonusSalvage}</span>
            </button>
          `;
        })
        .join('');
      contractGrid.querySelectorAll('.ir-contract-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cId = btn.dataset.contract;
          if (!contracts[cId]) return;
          profile.selectedContractId = cId;
          saveIronreefProfile(profile);
          onUiSound('confirm');
          renderMechBay();
          emitSettingsChange();
        });
      });
    }

    // Black-Box Dossier Codex Panel + Career Record Summary (dedicated view inside #ir-bay-scroll)
    const loadoutView = mechBlade.querySelector('#ir-bay-loadout');
    const bayScroll = mechBlade.querySelector('#ir-bay-scroll');
    const codexPanel = mechBlade.querySelector('#ir-codex-panel');
    const codexBtn = mechBlade.querySelector('#ir-bay-codex-btn');
    if (codexBtn) {
      codexBtn.textContent = codexOpen ? 'LOADOUT' : `CODEX ${profile.unlockedCodex.length}/${Object.keys(codex).length}`;
    }
    if (loadoutView) {
      loadoutView.style.display = codexOpen ? 'none' : 'flex';
    }
    if (codexPanel) {
      codexPanel.style.display = codexOpen ? 'flex' : 'none';
      if (codexOpen) {
        const cs = profile.careerStats || {};
        const entries = Object.values(codex);
        const totalPages = Math.max(1, Math.ceil(entries.length / CODEX_PAGE_SIZE));
        codexPage = Math.max(0, Math.min(totalPages - 1, codexPage));
        const slice = entries.slice(codexPage * CODEX_PAGE_SIZE, (codexPage + 1) * CODEX_PAGE_SIZE);
        const careerCard = `
          <div class="ir-dossier-card">
            <div class="ir-codex-title" style="color:#F59E0B;">PILOT DOSSIER · RANK ${rankInfo.rank} ${rankInfo.title}</div>
            <div class="ir-codex-text">Dives ${cs.dives || 0} · Wins ${cs.victories || 0} · Kills ${cs.kills || 0} · Rips ${cs.breachRips || 0} · Max ${cs.maxDepthM || 0}m · Bosses ${cs.leviathansSlain || 0}</div>
          </div>
          <div class="ir-codex-pager">
            <button class="ir-upg-btn" id="ir-codex-prev" ${codexPage <= 0 ? 'disabled' : ''}>&lt; PREV</button>
            <span>LOGS ${codexPage * CODEX_PAGE_SIZE + 1}-${Math.min(entries.length, (codexPage + 1) * CODEX_PAGE_SIZE)} / ${entries.length}</span>
            <button class="ir-upg-btn" id="ir-codex-next" ${codexPage >= totalPages - 1 ? 'disabled' : ''}>NEXT &gt;</button>
          </div>
        `;
        codexPanel.innerHTML =
          careerCard +
          slice
            .map((entry) => {
              const isUnlocked = profile.unlockedCodex.includes(entry.id);
              return `
                <div class="ir-codex-entry" data-locked="${!isUnlocked}">
                  <div class="ir-codex-title">${isUnlocked ? stripNonAsciiEmoji(entry.title) : 'ENCRYPTED BLACK-BOX'}</div>
                  <div class="ir-codex-text">${isUnlocked ? stripNonAsciiEmoji(entry.text) : 'Scan SOS wreck beacons or crack deep vaults to decrypt.'}</div>
                </div>
              `;
            })
            .join('');
        codexPanel.querySelector('#ir-codex-prev')?.addEventListener('click', () => {
          if (codexPage > 0) {
            codexPage--;
            onUiSound('back');
            renderMechBay();
          }
        });
        codexPanel.querySelector('#ir-codex-next')?.addEventListener('click', () => {
          if (codexPage < totalPages - 1) {
            codexPage++;
            onUiSound('confirm');
            renderMechBay();
          }
        });
        if (bayScroll) bayScroll.scrollTop = 0;
      }
    }
    titleDock?.render?.();
  };

  const renderPauseOptions = () => {
    pauseBlade.querySelector('#ir-opt-quality span').textContent = formatDesktopQualityLabel(profile.quality);
    pauseBlade.querySelector('#ir-opt-volume span').textContent = `MASTER AUDIO: ${Math.round(profile.volume * 100)}%`;
    const musicBtn = pauseBlade.querySelector('#ir-opt-music span');
    if (musicBtn) musicBtn.textContent = `MUSIC VOL: ${Math.round((profile.musicVolume ?? 0.72) * 100)}%`;
    const sfxBtn = pauseBlade.querySelector('#ir-opt-sfx span');
    if (sfxBtn) sfxBtn.textContent = `SFX VOL: ${Math.round((profile.sfxVolume ?? 0.90) * 100)}%`;
    const voSpan = pauseBlade.querySelector('#ir-opt-vo span');
    if (voSpan) voSpan.textContent = `VO VOL: ${Math.round((profile.voVolume ?? 0.95) * 100)}%`;
    const uiSpan = pauseBlade.querySelector('#ir-opt-ui span');
    if (uiSpan) uiSpan.textContent = `UI VOL: ${Math.round((profile.uiVolume ?? 0.75) * 100)}%`;
    const ambSpan = pauseBlade.querySelector('#ir-opt-amb span');
    if (ambSpan) ambSpan.textContent = `AMBIENCE VOL: ${Math.round((profile.ambienceVolume ?? 0.80) * 100)}%`;
    const monoSpan = pauseBlade.querySelector('#ir-opt-mono span');
    if (monoSpan) monoSpan.textContent = `MONO MIX: ${profile.monoMix ? 'ON' : 'OFF'}`;
    const tnSpan = pauseBlade.querySelector('#ir-opt-tinnitus span');
    if (tnSpan) tnSpan.textContent = `TINNITUS NOTCH: ${profile.tinnitusNotchHz > 0 ? `${profile.tinnitusNotchHz} HZ` : 'OFF'}`;
    const locSpan = pauseBlade.querySelector('#ir-opt-locale span');
    if (locSpan) locSpan.textContent = `LOCALE: ${getLocale().toUpperCase()}${getTextDir() === 'rtl' ? ' RTL' : ''}`;
    const glSpan = pauseBlade.querySelector('#ir-opt-glyphs span');
    if (glSpan) glSpan.textContent = `INPUT GLYPHS: ${(profile.glyphOverride || 'auto').toUpperCase()}`;
    const ssSpan = pauseBlade.querySelector('#ir-opt-subscale span');
    if (ssSpan) ssSpan.textContent = `SUBTITLE SCALE: ${Math.round((profile.subtitleScale || 1.0) * 100)}%`;
    const srSpan = pauseBlade.querySelector('#ir-opt-radar span');
    if (srSpan) srSpan.textContent = `SOUND RADAR: ${profile.soundRadar ? 'ON' : 'OFF'}`;
    const rmSpan = pauseBlade.querySelector('#ir-opt-rmotion span');
    if (rmSpan) rmSpan.textContent = `REDUCED MOTION: ${profile.reducedMotion ? 'ON' : 'OFF'}`;
    const drPreset = AUDIO_DYNAMIC_RANGE_PRESETS[normalizeDynamicRangePreset(profile.audioDynamicRange)];
    const drSpan = pauseBlade.querySelector('#ir-opt-dynrange span');
    if (drSpan) drSpan.textContent = `${t('options.audioRange')}: ${drPreset.label}`;
    pauseBlade.querySelector('#ir-opt-fps span').textContent = `FPS OVERLAY: ${showFps ? 'ON' : 'OFF'}`;
    const rFlashSpan = pauseBlade.querySelector('#ir-opt-rflash span');
    if (rFlashSpan) rFlashSpan.textContent = `${t('options.reducedFlash')}: ${profile.reducedFlash ? 'ON' : 'OFF'}`;
    flashGuard.setReducedFlash(profile.reducedFlash === true);
    const controlsContainer = pauseBlade.querySelector('#ir-ptab-controls');
    if (controlsContainer && pauseTab === 'CONTROLS') {
      renderKeybindControlsPanel(controlsContainer, getKeybinds?.() || null, {
        deviceFamily: activeInputDevice,
        onRebind: (act, code) => {
          onKeybindChange?.(act, code);
          syncHudInputGlyphs(hudEl, activeInputDevice, getKeybinds?.() || null);
        },
        onReset: () => {
          const next = onResetKeybinds?.() || null;
          syncHudInputGlyphs(hudEl, activeInputDevice, next);
          return next;
        },
        onUiSound,
      });
    }
    const resetBtn = pauseBlade.querySelector('#ir-opt-reset span');
    if (resetBtn) resetBtn.textContent = resetConfirmArmed ? 'CONFIRM RESET SAVE?' : 'RESET CAREER SAVE';
    const cbPreset = COLORBLIND_PRESETS[profile.colorblindMode] || COLORBLIND_PRESETS.default;
    const cbSpan = pauseBlade.querySelector('#ir-opt-cb span');
    if (cbSpan) cbSpan.textContent = `COLORBLIND: ${cbPreset.label}`;
    pauseBlade.querySelector('#ir-opt-hivis span').textContent = `FOG RELIEF: ${profile.highVisibility ? 'ON' : 'OFF'}`;
    const mbSpan = pauseBlade.querySelector('#ir-opt-mblur span');
    if (mbSpan) mbSpan.textContent = `MOTION BLUR: ${profile.motionBlur <= 0.01 ? 'OFF' : `${Math.round(profile.motionBlur * 100)}%`}`;
    const subSpan = pauseBlade.querySelector('#ir-opt-subs span');
    if (subSpan) subSpan.textContent = `SUBTITLES: ${profile.subtitles !== false ? 'ON' : 'OFF'}`;
    const scSpan = pauseBlade.querySelector('#ir-opt-hudscale span');
    if (scSpan) scSpan.textContent = `HUD SCALE: ${Math.round((profile.hudScale || 1.0) * 100)}%`;
    const shakeLabel = profile.screenShake <= 0.01 ? 'OFF' : `${Math.round(profile.screenShake * 100)}%`;
    pauseBlade.querySelector('#ir-opt-shake span').textContent = `SHAKE: ${shakeLabel}`;
    pauseBlade.querySelector('#ir-opt-fov span').textContent = `FOV: ${profile.fov}`;
    const sens = sanitizeMouseSensitivity(profile.mouseSensitivity ?? 1.0);
    const sensBtn = pauseBlade.querySelector('#ir-opt-sens span');
    if (sensBtn) sensBtn.textContent = `AIM SENS: ${sens.toFixed(2)}X`;
    const sensSlider = pauseBlade.querySelector('#ir-opt-sens-slider');
    if (sensSlider) sensSlider.value = sens.toFixed(2);
    const sensVal = pauseBlade.querySelector('#ir-opt-sens-val');
    if (sensVal) sensVal.textContent = `${sens.toFixed(2)}X`;
    const invBtn = pauseBlade.querySelector('#ir-opt-invert span');
    if (invBtn) invBtn.textContent = `INVERT PITCH: ${profile.invertPitch ? 'ON' : 'OFF'}`;
    pauseBlade.querySelector('#ir-opt-radio span').textContent = `RADIO COMMS: ${profile.radioComms ? 'ON' : 'OFF'}`;
    pauseBlade.querySelector('#ir-opt-plock span').textContent = `POINTER LOCK: ${profile.pointerLock ? 'ON' : 'OFF'}`;
    const guideSpan = pauseBlade.querySelector('#ir-opt-guidance span');
    if (guideSpan) guideSpan.textContent = `MISSION GUIDANCE: ${profile.missionGuidance !== false ? 'ON' : 'OFF'}`;
    const wingSpan = pauseBlade.querySelector('#ir-opt-wingman span');
    if (wingSpan) wingSpan.textContent = `SQUAD WINGMEN: ${WINGMAN_LABELS[profile.wingmanMode] || 'SOLO'}`;
    hudEl.querySelector('#ir-fps-pill').style.display = showFps ? 'block' : 'none';
    const fsSpan = pauseBlade.querySelector('#ir-opt-fullscreen span');
    if (fsSpan) {
      const isFs = typeof document !== 'undefined' && Boolean(document.fullscreenElement);
      fsSpan.textContent = `FULLSCREEN: ${isFs ? 'ON' : 'OFF'}`;
    }
  };

  const setPauseTab = (tabName) => {
    pauseTab = tabName;
    pauseBlade.querySelectorAll('[data-ptab]').forEach((b) => {
      b.dataset.active = String(b.dataset.ptab === tabName);
    });
    pauseBlade.querySelector('#ir-ptab-system').style.display = tabName === 'SYSTEM' ? 'flex' : 'none';
    pauseBlade.querySelector('#ir-ptab-controls').style.display = tabName === 'CONTROLS' ? 'flex' : 'none';
    pauseBlade.querySelector('#ir-ptab-access').style.display = tabName === 'ACCESS' ? 'flex' : 'none';
    if (tabName === 'CONTROLS') renderPauseOptions();
  };

  const setScreen = (rawNext) => {
    let next = String(rawNext || 'TITLE').toUpperCase();
    if (next === 'PAUSE' || next === 'OPTIONS' || next === 'SETTINGS') {
      if (next === 'OPTIONS' || next === 'SETTINGS') {
        try { setPauseTab('SYSTEM'); } catch (_) {}
      }
      next = 'PAUSED';
    }
    const isComposite = next === 'LOOKDEV_COMPOSITE';
    if (screen !== next && (screen === 'PLAYING' || screen === 'TITLE') && (next === 'PAUSED' || next === 'ONLINE' || next === 'MECH_BAY')) {
      previousScreen = screen;
    } else if (next === 'TITLE' || next === 'PLAYING') {
      previousScreen = next;
    }
    if (next !== 'MECH_BAY') codexOpen = false;
    screen = next;
    titleBlade.style.display = next === 'TITLE' || isComposite ? 'flex' : 'none';
    mechBlade.style.display = next === 'MECH_BAY' ? 'flex' : 'none';
    onlineBlade.style.display = next === 'ONLINE' ? 'flex' : 'none';
    pauseBlade.style.display = next === 'PAUSED' ? 'flex' : 'none';
    resultBlade.style.display = next === 'RESULT' ? 'flex' : 'none';
    titleBlade.dataset.modalState = next === 'TITLE' || isComposite ? 'open' : 'closing';
    mechBlade.dataset.modalState = next === 'MECH_BAY' ? 'open' : 'closing';
    onlineBlade.dataset.modalState = next === 'ONLINE' ? 'open' : 'closing';
    pauseBlade.dataset.modalState = next === 'PAUSED' ? 'open' : 'closing';
    resultBlade.dataset.modalState = next === 'RESULT' ? 'open' : 'closing';
    hudEl.style.display = next === 'PLAYING' ? 'block' : 'none';
    const hudChildIds = [
      '#ir-world-markers',
      '#ir-boss-bar',
      '#ir-divebell-prompt',
      '#ir-aim-reticle',
      '#ir-vitals',
      '#ir-v2-radio-strip',
      '#ir-v2-reticle-rings',
      '#ir-v2-augment-bar',
      '#ir-v4-obj-pill',
      '#ir-v4-wp-layer',
      '#ir-v4-wp',
    ];
    if (next !== 'PLAYING') {
      for (const hid of hudChildIds) {
        const node = hudEl.querySelector(hid);
        if (node) node.style.display = 'none';
      }
      hudEl.dataset.divebellVisible = 'false';
      const ctxEl = hudEl.querySelector('#ir-ctx-prompt');
      if (ctxEl) ctxEl.style.opacity = '0';
      const vigEl = hitVignetteEl;
      if (vigEl) vigEl.style.opacity = '0';
    } else {
      for (const hid of hudChildIds) {
        const node = hudEl.querySelector(hid);
        if (node) node.style.display = hid === '#ir-aim-reticle' ? 'block' : '';
      }
    }
    if (next === 'TITLE') renderTitleOperationPill();
    if (next === 'MECH_BAY') renderMechBay();
    if (next === 'PAUSED') {
      resetConfirmArmed = false;
      renderPauseOptions();
    }
    const modalMap = { PAUSED: pauseBlade, MECH_BAY: mechBlade, ONLINE: onlineBlade, RESULT: resultBlade };
    for (const key of ['PAUSED', 'MECH_BAY', 'ONLINE', 'RESULT']) {
      if (key !== next) modalFocus.pop(`ir_${key}`);
    }
    if (modalMap[next]) {
      modalFocus.push(`ir_${next}`, modalMap[next], () => {
        if (next === 'PAUSED' || next === 'ONLINE' || next === 'MECH_BAY') {
          const target = previousScreen === 'PLAYING' ? 'PLAYING' : 'TITLE';
          if (target === 'PLAYING') onBeforeEnterPlay();
          setScreen(target);
          if (target === 'PLAYING') onResumeFromPause();
        } else {
          setScreen('TITLE');
        }
      });
    }
    onPauseChange(next === 'PAUSED' || (next === 'ONLINE' && previousScreen === 'PLAYING'));
  };

  const showPromptSlot = (label, durationMs = 1900, maxWords = 4, kind = 'ctx') => {
    const el = hudEl.querySelector('#ir-ctx-prompt');
    if (!el) return false;
    const clean = stripNonAsciiEmoji(label).toUpperCase().split(/\s+/).filter(Boolean).slice(0, maxWords).join(' ');
    if (!clean) return false;
    el.dataset.kind = kind;
    el.textContent = clean;
    el.style.opacity = '1';
    if (promptTimer) clearTimeout(promptTimer);
    promptTimer = setTimeout(() => {
      el.style.opacity = '0';
    }, durationMs);
    return true;
  };

  const flashContextualPrompt = (label, durationMs = 1900) => {
    return showPromptSlot(label, durationMs, 4, 'ctx');
  };

  const flashRadioCallout = (label, durationMs = 2600) => {
    if (!profile.radioComms) return false;
    return showPromptSlot(label, durationMs, 5, 'radio');
  };

  const notifyOnboardingAction = (action) => {
    const key = String(action || '').toLowerCase();
    const valid = ['sonar', 'vault', 'extract'];
    let newlyCompleted = false;
    if (valid.includes(key) && !completedOnboarding.has(key)) {
      completedOnboarding.add(key);
      newlyCompleted = true;
      if (key === 'sonar' && !completedOnboarding.has('vault')) {
        flashRadioCallout('VANE: CRACK VAULT [F]', 2800);
      } else if (key === 'vault' && !completedOnboarding.has('extract')) {
        flashRadioCallout('VANE: LAUNCH LIFT-BAG [F]', 2800);
      } else if (key === 'extract') {
        flashRadioCallout('VANE: HOLD LIFT-BAG ZONE', 2800);
      }
      if (completedOnboarding.size >= 3 && !profile.onboardingDone) {
        profile.onboardingDone = true;
        saveIronreefProfile(profile);
      }
    }
    const nextBeat = valid.find((b) => !completedOnboarding.has(b)) || null;
    return {
      action: key,
      newlyCompleted,
      completed: Array.from(completedOnboarding),
      nextBeat,
    };
  };

  const launchDive = (mode = selectedMode, roomCode = activeRoomCode, operationId = profile.selectedOperationId) => {
    onBeforeEnterPlay();
    playUiAudio('confirm');
    const ops = getExpeditionOperations();
    const resolvedOp = ops[operationId] ? operationId : (mode === 'pvpve_2v2' ? 'pvpve_2v2' : 'op_1_sunlit_shelf');
    const resolvedMode = ops[resolvedOp]?.mode || mode || 'coop_pve';
    selectedMode = resolvedMode;
    setScreen('PLAYING');
    onStartDive({
      mode: resolvedMode,
      operationId: resolvedOp,
      roomCode,
      frameId: profile.selectedFrameId,
      liveryId: profile.selectedLiveryId,
      contractId: profile.selectedContractId,
      wingmanMode: profile.wingmanMode || 'solo',
      missionGuidance: profile.missionGuidance !== false,
      equippedMods: getEquippedModsForFrame(profile.selectedFrameId),
      upgrades: { ...profile.upgrades },
    });
  };

  // -------------------------------------------------------------------------
  // Event Wiring & Shared v3 Title Command Dock / Room Flows
  // -------------------------------------------------------------------------
  const cycleOperation = (delta = 1) => {
    const order = getOperationOrder();
    const ops = getExpeditionOperations();
    if (order.length === 0) return;
    const cur = Math.max(0, order.indexOf(profile.selectedOperationId));
    const idx = (cur + delta + order.length) % order.length;
    const nextOpId = order[idx];
    profile.selectedOperationId = nextOpId;
    selectedMode = ops[nextOpId]?.mode || 'coop_pve';
    saveIronreefProfile(profile);
    renderTitleOperationPill();
    onSelectOperation(nextOpId);
    emitSettingsChange();
  };

  const copyRoomInvite = (code = activeRoomCode) => {
    if (!code || typeof window === 'undefined') return '';
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('room', code);
    url.searchParams.set('mode', selectedMode);
    url.searchParams.set('op', profile.selectedOperationId);
    const inviteUrl = url.toString();
    if (typeof onCopyInvite === 'function') {
      onCopyInvite({ roomCode: code, url: inviteUrl, mode: selectedMode, operationId: profile.selectedOperationId });
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(inviteUrl).catch(() => {});
    }
    return inviteUrl;
  };

  const setWingmanModeInternal = (nextMode, { emit = true } = {}) => {
    const clean = VALID_WINGMAN_MODES.includes(nextMode) ? nextMode : 'solo';
    profile.wingmanMode = clean;
    saveIronreefProfile(profile);
    renderTitleOperationPill();
    renderPauseOptions();
    if (emit) {
      onWingmanModeChange(clean);
      emitSettingsChange();
    }
    return clean;
  };

  const setMissionGuidanceInternal = (nextOn, { emit = true } = {}) => {
    profile.missionGuidance = Boolean(nextOn);
    saveIronreefProfile(profile);
    renderTitleOperationPill();
    renderPauseOptions();
    if (emit) {
      onMissionGuidanceChange(profile.missionGuidance);
      emitSettingsChange();
    }
    return profile.missionGuidance;
  };

  const hostRoomAction = async () => {
    const res = await onHostRoom({
      mode: selectedMode,
      operationId: profile.selectedOperationId,
      contractId: profile.selectedContractId,
      wingmanMode: profile.wingmanMode || 'solo',
      frameId: profile.selectedFrameId,
    });
    const code = typeof res === 'string' ? res : res?.roomCode || '';
    if (code) {
      activeRoomCode = code;
      isRoomHost = true;
      const badge = onlineBlade.querySelector('#ir-room-code-badge');
      if (badge) badge.style.display = 'flex';
      const codeTxt = onlineBlade.querySelector('#ir-room-code-text');
      if (codeTxt) codeTxt.textContent = code;
      const pingTxt = onlineBlade.querySelector('#ir-room-ping-badge');
      if (pingTxt) pingTxt.textContent = 'COPIED';
      const inviteBtn = onlineBlade.querySelector('#ir-copy-invite-btn');
      if (inviteBtn) inviteBtn.style.display = 'flex';
      const launchBtn = onlineBlade.querySelector('#ir-online-launch');
      if (launchBtn) launchBtn.style.display = 'flex';
      titleDock?.syncRoomState?.({ roomCode: code, mode: selectedMode });
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).catch(() => {});
      }
    }
    return res;
  };

  const joinRoomAction = async (rawCode) => {
    const code = String(rawCode || '').trim().toUpperCase();
    if (code.length !== 4) return { ok: false };
    const badge = onlineBlade.querySelector('#ir-room-code-badge');
    if (badge) badge.style.display = 'flex';
    const codeTxt = onlineBlade.querySelector('#ir-room-code-text');
    if (codeTxt) codeTxt.textContent = code;
    const pingTxt = onlineBlade.querySelector('#ir-room-ping-badge');
    if (pingTxt) pingTxt.textContent = 'LINKING';
    const res = await onJoinRoom(code, { frameId: profile.selectedFrameId });
    if (res && res.ok !== false) {
      activeRoomCode = code;
      isRoomHost = false;
      if (res.mode) setModeUi(res.mode);
      if (pingTxt) pingTxt.textContent = 'LINKED';
      titleDock?.syncRoomState?.({ roomCode: code, mode: res.mode || selectedMode });
      launchDive(res.mode || selectedMode, code);
    } else if (pingTxt) {
      pingTxt.textContent = 'NO HOST';
    }
    return res;
  };

  const triggerTrainingDive = () => {
    onBeforeEnterPlay();
    playUiAudio('confirm');
    selectedMode = 'coop_pve';
    activeRoomCode = '';
    isRoomHost = false;
    if (typeof onStartTrainingDive === 'function') {
      setScreen('PLAYING');
      onStartTrainingDive({
        mode: 'coop_pve',
        operationId: 'op_1_sunlit_shelf',
        frameId: profile.selectedFrameId,
        liveryId: profile.selectedLiveryId,
        contractId: profile.selectedContractId,
        wingmanMode: profile.wingmanMode || 'solo',
        missionGuidance: profile.missionGuidance !== false,
        equippedMods: getEquippedModsForFrame(profile.selectedFrameId),
        upgrades: { ...profile.upgrades },
      });
    } else {
      launchDive('coop_pve', '', 'op_1_sunlit_shelf');
    }
  };

  // Mount v3 Bathysphere Glass-Blade Title Dock (#ir-btn-training / TRAINING DIVE preserved)
  titleDock = createV3TitleDock({
    titleBlade,
    trainingLabel: 'TRAINING DIVE',
    getProfile: () => profile,
    getSelectedOperation,
    getPilotRankInfo,
    getSelectedMode: () => selectedMode,
    getActiveRoomCode: () => activeRoomCode,
    getIsRoomHost: () => isRoomHost,
    getWingmanMode: () => profile.wingmanMode || 'solo',
    getMissionGuidance: () => profile.missionGuidance !== false,
    onCycleOperation: (delta) => cycleOperation(delta),
    onSelectWingmanMode: (wm) => setWingmanModeInternal(wm),
    onToggleGuidance: () => setMissionGuidanceInternal(!(profile.missionGuidance !== false)),
    onDeployDive: () => {
      const op = getSelectedOperation();
      selectedMode = op.mode || 'coop_pve';
      const roomToLaunch = isRoomHost && activeRoomCode ? activeRoomCode : '';
      if (!roomToLaunch) activeRoomCode = '';
      launchDive(selectedMode, roomToLaunch, op.id);
    },
    onTrainingDive: triggerTrainingDive,
    onOpenMechBay: () => setScreen('MECH_BAY'),
    onOpenOnline: () => setScreen('ONLINE'),
    onOpenOptions: () => setScreen('PAUSED'),
    onSelectMode: (modeId) => setModeUi(modeId),
    onHostRoom: hostRoomAction,
    onJoinRoom: joinRoomAction,
    onCopyInvite: copyRoomInvite,
    audioCallbacks: {
      onHover: () => playUiAudio('hover'),
      onConfirm: () => playUiAudio('confirm'),
      onTab: () => playUiAudio('tab'),
      onBack: () => playUiAudio('back'),
    },
  });

  // Wire tactile hover & keyboard focus sounds across Mech Bay, Online, Options, Result drawers
  [mechBlade, onlineBlade, pauseBlade, resultBlade].forEach((drawer) => {
    drawer.querySelectorAll('button, input, .ir-mech-card').forEach((el) => {
      el.addEventListener('mouseenter', () => playUiAudio('hover'));
      el.addEventListener('focus', () => playUiAudio('hover'));
    });
  });

  // Mech Bay Blade
  mechBlade.querySelectorAll('.ir-mech-card').forEach((card) => {
    card.addEventListener('click', () => {
      const fId = card.dataset.frame;
      if (!MECH_FRAMES[fId]) return;
      profile.selectedFrameId = fId;
      saveIronreefProfile(profile);
      onUiSound('confirm');
      renderMechBay();
      onSelectMech(fId);
    });
  });
  mechBlade.querySelector('#ir-bay-dive').addEventListener('click', () => launchDive(selectedMode, activeRoomCode));
  mechBlade.querySelector('#ir-bay-codex-btn').addEventListener('click', () => {
    playUiAudio('tab');
    codexOpen = !codexOpen;
    renderMechBay();
  });
  mechBlade.querySelector('#ir-bay-back').addEventListener('click', () => {
    playUiAudio('back');
    setScreen('TITLE');
  });

  // Online Room Blade
  const setModeUi = (modeId, opOverride = null) => {
    const isApexRaid = opOverride === 'op_4_apex_boss_raid' || modeId === 'op_4_apex_boss_raid';
    if (isApexRaid) {
      selectedMode = 'coop_pve';
      profile.selectedOperationId = 'op_4_apex_boss_raid';
      saveIronreefProfile(profile);
      renderTitleOperationPill();
      onSelectOperation('op_4_apex_boss_raid');
    } else {
      selectedMode = MATCH_MODES[modeId] ? modeId : 'coop_pve';
      if (selectedMode === 'pvpve_2v2') {
        profile.selectedOperationId = 'pvpve_2v2';
      } else if (profile.selectedOperationId === 'op_4_apex_boss_raid' || profile.selectedOperationId === 'pvpve_2v2') {
        profile.selectedOperationId = 'op_1_sunlit_shelf';
      }
      saveIronreefProfile(profile);
      renderTitleOperationPill();
      onSelectOperation(profile.selectedOperationId);
    }
    const raidActive = profile.selectedOperationId === 'op_4_apex_boss_raid';
    onlineBlade.querySelector('#ir-mode-coop').dataset.active = String(selectedMode === 'coop_pve' && !raidActive);
    onlineBlade.querySelector('#ir-mode-pvpve').dataset.active = String(selectedMode === 'pvpve_2v2');
    const raidBtn = onlineBlade.querySelector('#ir-mode-raid');
    if (raidBtn) raidBtn.dataset.active = String(raidActive);
    onModeChange(selectedMode);
  };
  onlineBlade.querySelector('#ir-mode-coop').addEventListener('click', () => {
    onUiSound('confirm');
    setModeUi('coop_pve');
  });
  onlineBlade.querySelector('#ir-mode-pvpve').addEventListener('click', () => {
    onUiSound('confirm');
    setModeUi('pvpve_2v2');
  });
  onlineBlade.querySelector('#ir-mode-raid')?.addEventListener('click', () => {
    onUiSound('confirm');
    setModeUi('coop_pve', 'op_4_apex_boss_raid');
  });

  const savedTurn = loadSavedTurnConfig();
  if (savedTurn) {
    const uEl = onlineBlade.querySelector('#ir-turn-url');
    const usrEl = onlineBlade.querySelector('#ir-turn-user');
    if (uEl) uEl.value = savedTurn.url || '';
    if (usrEl) usrEl.value = savedTurn.username || '';
  }
  onlineBlade.querySelector('#ir-turn-toggle-btn')?.addEventListener('click', () => {
    onUiSound('confirm');
    turnDrawerOpen = !turnDrawerOpen;
    const dr = onlineBlade.querySelector('#ir-turn-drawer');
    if (dr) dr.style.display = turnDrawerOpen ? 'flex' : 'none';
    const sp = onlineBlade.querySelector('#ir-turn-toggle-btn span:last-child');
    if (sp) sp.textContent = turnDrawerOpen ? '-' : '+';
  });
  onlineBlade.querySelector('#ir-turn-save-btn')?.addEventListener('click', () => {
    onUiSound('confirm');
    const url = onlineBlade.querySelector('#ir-turn-url')?.value?.trim() || '';
    const username = onlineBlade.querySelector('#ir-turn-user')?.value?.trim() || '';
    const credential = onlineBlade.querySelector('#ir-turn-cred')?.value?.trim() || '';
    saveTurnConfig({ url, username, credential });
    onTurnConfigChange({ url, username, credential });
    const btn = onlineBlade.querySelector('#ir-turn-save-btn');
    if (btn) {
      btn.textContent = url ? 'TURN SAVED' : 'TURN CLEARED';
      setTimeout(() => { btn.textContent = 'SAVE TURN RELAY'; }, 1400);
    }
  });

  onlineBlade.querySelector('#ir-host-copy-btn').addEventListener('click', async () => {
    playUiAudio('confirm');
    await hostRoomAction();
  });

  onlineBlade.querySelector('#ir-copy-invite-btn')?.addEventListener('click', () => {
    if (!activeRoomCode || typeof window === 'undefined') return;
    playUiAudio('confirm');
    copyRoomInvite(activeRoomCode);
    const span = onlineBlade.querySelector('#ir-copy-invite-btn span');
    if (span) {
      span.textContent = 'INVITE LINK COPIED';
      setTimeout(() => {
        span.textContent = 'COPY INVITE LINK';
      }, 1800);
    }
  });

  const joinInput = onlineBlade.querySelector('#ir-join-input');
  joinInput.addEventListener('input', () => {
    joinInput.value = joinInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  });

  onlineBlade.querySelector('#ir-join-btn').addEventListener('click', async () => {
    const code = joinInput.value.trim().toUpperCase();
    if (code.length !== 4) return;
    playUiAudio('confirm');
    await joinRoomAction(code);
  });

  onlineBlade.querySelector('#ir-online-launch').addEventListener('click', () => {
    launchDive(selectedMode, activeRoomCode);
  });

  onlineBlade.querySelector('#ir-online-back').addEventListener('click', () => {
    playUiAudio('back');
    if (activeRoomCode) {
      activeRoomCode = '';
      isRoomHost = false;
      onLeaveRoom();
    }
    titleDock?.render?.();
    const targetScreen = previousScreen === 'PLAYING' ? 'PLAYING' : 'TITLE';
    if (targetScreen === 'PLAYING') onBeforeEnterPlay();
    setScreen(targetScreen);
    if (targetScreen === 'PLAYING') onResumeFromPause();
  });

  // Pause / Options / Accessibility Blade
  pauseBlade.querySelectorAll('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      playUiAudio('tab');
      setPauseTab(btn.dataset.ptab);
    });
  });

  const qualityCycle = ['balanced', 'high', 'ultra'];
  pauseBlade.querySelector('#ir-opt-quality').addEventListener('click', () => {
    onUiSound('confirm');
    const idx = (qualityCycle.indexOf(profile.quality) + 1) % qualityCycle.length;
    profile.quality = qualityCycle[idx];
    saveIronreefProfile(profile);
    renderPauseOptions();
    onQualityChange(profile.quality);
    emitSettingsChange();
  });

  const volCycle = [0.85, 1.0, 0.5, 0.0];
  pauseBlade.querySelector('#ir-opt-volume').addEventListener('click', () => {
    onUiSound('confirm');
    const idx = volCycle.findIndex((v) => Math.abs(v - profile.volume) < 0.05);
    profile.volume = volCycle[(idx + 1) % volCycle.length];
    saveIronreefProfile(profile);
    renderPauseOptions();
    onVolumeChange(profile.volume);
    emitSettingsChange();
  });

  const subVolCycle = [0.72, 1.0, 0.45, 0.0];
  pauseBlade.querySelector('#ir-opt-music')?.addEventListener('click', () => {
    onUiSound('confirm');
    const idx = subVolCycle.findIndex((v) => Math.abs(v - (profile.musicVolume ?? 0.72)) < 0.06);
    profile.musicVolume = subVolCycle[(idx + 1) % subVolCycle.length];
    saveIronreefProfile(profile);
    renderPauseOptions();
    onMusicVolumeChange(profile.musicVolume);
    emitSettingsChange();
  });

  const sfxCycle = [0.90, 1.0, 0.55, 0.0];
  pauseBlade.querySelector('#ir-opt-sfx')?.addEventListener('click', () => {
    onUiSound('confirm');
    const idx = sfxCycle.findIndex((v) => Math.abs(v - (profile.sfxVolume ?? 0.90)) < 0.06);
    profile.sfxVolume = sfxCycle[(idx + 1) % sfxCycle.length];
    saveIronreefProfile(profile);
    renderPauseOptions();
    onSfxVolumeChange(profile.sfxVolume);
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-dynrange')?.addEventListener('click', () => {
    onUiSound('confirm');
    const cur = normalizeDynamicRangePreset(profile.audioDynamicRange);
    const idx = (AUDIO_DYNAMIC_RANGE_ORDER.indexOf(cur) + 1) % AUDIO_DYNAMIC_RANGE_ORDER.length;
    profile.audioDynamicRange = AUDIO_DYNAMIC_RANGE_ORDER[idx];
    saveIronreefProfile(profile);
    renderPauseOptions();
    onDynamicRangeChange(profile.audioDynamicRange);
    emitSettingsChange();
  });

  const bindGainCycle = (id, key, fb) => {
    pauseBlade.querySelector(id)?.addEventListener('click', () => {
      onUiSound('confirm');
      const opts = [0.95, 1.0, 0.65, 0.35, 0.0];
      const cur = profile[key] ?? fb;
      const idx = opts.findIndex((v) => Math.abs(v - cur) < 0.06);
      profile[key] = opts[(idx + 1) % opts.length];
      saveIronreefProfile(profile); renderPauseOptions(); emitSettingsChange();
    });
  };
  bindGainCycle('#ir-opt-vo', 'voVolume', 0.95);
  bindGainCycle('#ir-opt-ui', 'uiVolume', 0.75);
  bindGainCycle('#ir-opt-amb', 'ambienceVolume', 0.80);
  pauseBlade.querySelector('#ir-opt-mono')?.addEventListener('click', () => {
    onUiSound('confirm'); profile.monoMix = !profile.monoMix;
    saveIronreefProfile(profile); renderPauseOptions(); emitSettingsChange();
  });
  pauseBlade.querySelector('#ir-opt-tinnitus')?.addEventListener('click', () => {
    onUiSound('confirm');
    const opts = [0, 2500, 4000, 6000];
    profile.tinnitusNotchHz = opts[(opts.indexOf(Number(profile.tinnitusNotchHz) || 0) + 1) % opts.length];
    saveIronreefProfile(profile); renderPauseOptions(); emitSettingsChange();
  });
  pauseBlade.querySelector('#ir-opt-locale')?.addEventListener('click', () => {
    onUiSound('confirm');
    const modes = [['en-US', 'ltr'], ['pseudo', 'ltr'], ['pseudo', 'rtl']];
    const cur = modes.findIndex(([l, d]) => l === getLocale() && d === getTextDir());
    const [nl, nd] = modes[(cur + 1) % modes.length];
    profile.locale = nl; profile.textDir = nd;
    setLocale(nl); setTextDir(nd); applyDocumentDirection(document);
    saveIronreefProfile(profile); renderPauseOptions(); emitSettingsChange();
  });
  pauseBlade.querySelector('#ir-opt-glyphs')?.addEventListener('click', () => {
    onUiSound('confirm');
    const order = ['auto', 'kbm', 'xbox', 'dualsense'];
    const next = order[(order.indexOf(profile.glyphOverride || 'auto') + 1) % order.length];
    profile.glyphOverride = next;
    activeInputDevice = next === 'auto' ? 'kbm' : next;
    syncHudInputGlyphs(hudEl, activeInputDevice, getKeybinds?.() || null);
    saveIronreefProfile(profile); renderPauseOptions();
  });
  pauseBlade.querySelector('#ir-opt-subscale')?.addEventListener('click', () => {
    onUiSound('confirm');
    const opts = [1.0, 1.25, 1.5, 1.75, 2.0];
    const idx = opts.findIndex((v) => Math.abs(v - (profile.subtitleScale || 1.0)) < 0.05);
    profile.subtitleScale = opts[(idx + 1) % opts.length];
    saveIronreefProfile(profile); renderPauseOptions(); emitSettingsChange();
  });
  pauseBlade.querySelector('#ir-opt-radar')?.addEventListener('click', () => {
    onUiSound('confirm'); profile.soundRadar = !profile.soundRadar;
    saveIronreefProfile(profile); renderPauseOptions(); emitSettingsChange();
  });
  pauseBlade.querySelector('#ir-opt-rmotion')?.addEventListener('click', () => {
    onUiSound('confirm'); profile.reducedMotion = !profile.reducedMotion;
    saveIronreefProfile(profile); renderPauseOptions(); emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-export-save')?.addEventListener('click', () => {
    onUiSound('confirm');
    const payload = buildPortableExportPayload(getProfileSnapshot());
    try {
      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ironreef_save_v5.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (_) {}
    flashContextualPrompt(t('options.saveExported'), 1600);
  });

  pauseBlade.querySelector('#ir-opt-import-save')?.addEventListener('click', () => {
    onUiSound('tab');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      file.text().then((raw) => {
        const parsed = importProfileJson(raw);
        if (!parsed.ok) {
          onUiSound('back');
          flashContextualPrompt(t('options.saveImportFail'), 1800);
          return;
        }
        saveIronreefProfile(parsed.data);
        Object.assign(profile, loadIronreefProfile());
        renderTitleOperationPill();
        renderMechBay();
        renderPauseOptions();
        onSettingsChange(getProfileSnapshot());
        onUiSound('confirm');
        flashContextualPrompt(t('options.saveImported'), 1800);
      }).catch(() => flashContextualPrompt(t('options.saveImportFail'), 1800));
    });
    input.click();
  });

  pauseBlade.querySelector('#ir-opt-rflash')?.addEventListener('click', () => {
    onUiSound('confirm');
    profile.reducedFlash = !profile.reducedFlash;
    flashGuard.setReducedFlash(profile.reducedFlash);
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-reset')?.addEventListener('click', () => {
    if (!resetConfirmArmed) {
      resetConfirmArmed = true;
      onUiSound('back');
      renderPauseOptions();
      if (resetConfirmTimer) clearTimeout(resetConfirmTimer);
      resetConfirmTimer = setTimeout(() => {
        resetConfirmArmed = false;
        renderPauseOptions();
      }, 4000);
      return;
    }
    resetConfirmArmed = false;
    if (resetConfirmTimer) clearTimeout(resetConfirmTimer);
    const fresh = resetIronreefProfile();
    Object.assign(profile, fresh);
    completedOnboarding.clear();
    selectedMode = 'coop_pve';
    onUiSound('confirm');
    renderTitleOperationPill();
    renderMechBay();
    renderPauseOptions();
    onSelectMech(profile.selectedFrameId);
    onSelectLivery(profile.selectedLiveryId);
    onProfileReset(getProfileSnapshot());
    emitSettingsChange();
  });

  const applyMouseSensitivity = (nextVal, playSound = true) => {
    profile.mouseSensitivity = sanitizeMouseSensitivity(nextVal);
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
    if (playSound) onUiSound('confirm');
  };

  pauseBlade.querySelector('#ir-opt-sens-slider')?.addEventListener('input', (e) => {
    applyMouseSensitivity(e.target?.value, false);
  });

  pauseBlade.querySelector('#ir-opt-sens-slider')?.addEventListener('change', () => {
    onUiSound('confirm');
  });

  pauseBlade.querySelector('#ir-opt-sens-dec')?.addEventListener('click', () => {
    applyMouseSensitivity((profile.mouseSensitivity ?? 1.0) - 0.05, true);
  });

  pauseBlade.querySelector('#ir-opt-sens-inc')?.addEventListener('click', () => {
    applyMouseSensitivity((profile.mouseSensitivity ?? 1.0) + 0.05, true);
  });

  pauseBlade.querySelector('#ir-opt-sens')?.addEventListener('click', () => {
    const cur = sanitizeMouseSensitivity(profile.mouseSensitivity ?? 1.0);
    const nextPreset = VALID_SENSITIVITIES.find((v) => v > cur + 1e-6) ?? VALID_SENSITIVITIES[0];
    applyMouseSensitivity(nextPreset, true);
  });

  pauseBlade.querySelector('#ir-opt-invert')?.addEventListener('click', () => {
    onUiSound('confirm');
    profile.invertPitch = !profile.invertPitch;
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-fps').addEventListener('click', () => {
    onUiSound('confirm');
    showFps = !showFps;
    renderPauseOptions();
    onFpsToggle(showFps);
  });

  pauseBlade.querySelector('#ir-opt-cb')?.addEventListener('click', () => {
    onUiSound('confirm');
    const idx = (VALID_COLORBLIND_MODES.indexOf(profile.colorblindMode) + 1) % VALID_COLORBLIND_MODES.length;
    profile.colorblindMode = VALID_COLORBLIND_MODES[idx];
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-mblur')?.addEventListener('click', () => {
    onUiSound('confirm');
    const idx = VALID_MOTION_BLURS.findIndex((v) => Math.abs(v - (profile.motionBlur ?? 0.5)) < 0.05);
    profile.motionBlur = VALID_MOTION_BLURS[(idx + 1) % VALID_MOTION_BLURS.length];
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-subs')?.addEventListener('click', () => {
    onUiSound('confirm');
    profile.subtitles = profile.subtitles === false;
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-hudscale')?.addEventListener('click', () => {
    onUiSound('confirm');
    const idx = VALID_HUD_SCALES.findIndex((v) => Math.abs(v - (profile.hudScale ?? 1.0)) < 0.03);
    profile.hudScale = VALID_HUD_SCALES[(idx + 1) % VALID_HUD_SCALES.length];
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-hivis').addEventListener('click', () => {
    onUiSound('confirm');
    profile.highVisibility = !profile.highVisibility;
    saveIronreefProfile(profile);
    renderPauseOptions();
    onHighVisibilityChange(profile.highVisibility);
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-shake').addEventListener('click', () => {
    onUiSound('confirm');
    const idx = VALID_SCREEN_SHAKES.findIndex((v) => Math.abs(v - profile.screenShake) < 0.05);
    profile.screenShake = VALID_SCREEN_SHAKES[(idx + 1) % VALID_SCREEN_SHAKES.length];
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-fov').addEventListener('click', () => {
    onUiSound('confirm');
    const idx = VALID_FOVS.indexOf(profile.fov);
    profile.fov = VALID_FOVS[(idx + 1) % VALID_FOVS.length];
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-radio').addEventListener('click', () => {
    onUiSound('confirm');
    profile.radioComms = !profile.radioComms;
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-guidance')?.addEventListener('click', () => {
    onUiSound('confirm');
    setMissionGuidanceInternal(!(profile.missionGuidance !== false));
  });

  pauseBlade.querySelector('#ir-opt-wingman')?.addEventListener('click', () => {
    onUiSound('confirm');
    const idx = (VALID_WINGMAN_MODES.indexOf(profile.wingmanMode) + 1) % VALID_WINGMAN_MODES.length;
    setWingmanModeInternal(VALID_WINGMAN_MODES[idx]);
  });

  pauseBlade.querySelector('#ir-opt-plock').addEventListener('click', () => {
    onUiSound('confirm');
    profile.pointerLock = !profile.pointerLock;
    saveIronreefProfile(profile);
    renderPauseOptions();
    emitSettingsChange();
  });

  pauseBlade.querySelector('#ir-opt-fullscreen')?.addEventListener('click', () => {
    onUiSound('confirm');
    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        const p = document.exitFullscreen?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else {
        const p = document.documentElement?.requestFullscreen?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (_) {}
  });

  pauseBlade.querySelector('#ir-pause-resume').addEventListener('click', () => {
    const targetScreen = previousScreen === 'PLAYING' ? 'PLAYING' : 'TITLE';
    if (targetScreen === 'PLAYING') onBeforeEnterPlay();
    onUiSound('confirm');
    setScreen(targetScreen);
    if (targetScreen === 'PLAYING') onResumeFromPause();
  });

  pauseBlade.querySelector('#ir-pause-title').addEventListener('click', () => {
    onUiSound('back');
    setScreen('TITLE');
    onReturnToTitle();
  });

  // Result Blade
  let nextResultOpId = null;
  resultBlade.querySelector('#ir-res-next')?.addEventListener('click', () => {
    if (!nextResultOpId) return;
    const ops = getExpeditionOperations();
    if (ops[nextResultOpId]) {
      profile.selectedOperationId = nextResultOpId;
      selectedMode = ops[nextResultOpId].mode || 'coop_pve';
      saveIronreefProfile(profile);
      renderTitleOperationPill();
      onSelectOperation(nextResultOpId);
      launchDive(selectedMode, activeRoomCode, nextResultOpId);
    }
  });
  resultBlade.querySelector('#ir-res-again').addEventListener('click', () =>
    launchDive(selectedMode, activeRoomCode, profile.selectedOperationId)
  );
  resultBlade.querySelector('#ir-res-bay').addEventListener('click', () => {
    onUiSound('confirm');
    setScreen('MECH_BAY');
  });

  // Keyboard Escape flow
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (screen === 'PLAYING') {
        onUiSound('back');
        setScreen('PAUSED');
      } else if (screen === 'PAUSED') {
        const targetScreen = previousScreen === 'PLAYING' ? 'PLAYING' : 'TITLE';
        if (targetScreen === 'PLAYING') onBeforeEnterPlay();
        onUiSound('confirm');
        setScreen(targetScreen);
        if (targetScreen === 'PLAYING') onResumeFromPause();
      } else if (screen === 'MECH_BAY' || screen === 'ONLINE') {
        onUiSound('back');
        const targetScreen = previousScreen === 'PLAYING' ? 'PLAYING' : 'TITLE';
        if (targetScreen === 'PLAYING') onBeforeEnterPlay();
        setScreen(targetScreen);
        if (targetScreen === 'PLAYING') onResumeFromPause();
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);
  const onFullscreenChange = () => renderPauseOptions();
  if (typeof document !== 'undefined') {
    document.addEventListener('fullscreenchange', onFullscreenChange);
  }

  renderTitleOperationPill();
  renderMechBay();
  renderPauseOptions();

  // -------------------------------------------------------------------------
  // Public API for src/main.mjs
  // -------------------------------------------------------------------------
  return {
    baseKit,
    getHudElement: () => hudEl,
    getRootElement: () => root,
    getProfile: getProfileSnapshot,
    getScreen: () => screen,
    setScreen,
    flashContextualPrompt,
    flashRadioCallout,
    flashHitmarker,
    pulseCrosshairRecoil,
    spawnDamageNumber,
    flashHitVignette,
    notifyOnboardingAction,
    getEquippedModsForFrame,
    getSelectedOperation,
    setWingmanMode: setWingmanModeInternal,
    setMissionGuidance: setMissionGuidanceInternal,
    getHudMetrics: () => v3HudCtrl.getHudMetrics(),
    setInputDevice(deviceFamily = 'kbm') {
      const ov = profile.glyphOverride && profile.glyphOverride !== 'auto' ? profile.glyphOverride : null;
      const next = ov || String(deviceFamily || 'kbm').toLowerCase();
      if (next === activeInputDevice) return;
      activeInputDevice = next;
      syncHudInputGlyphs(hudEl, activeInputDevice, getKeybinds?.() || null);
    },
    exportSaveJson: () => buildPortableExportPayload(getProfileSnapshot()),
    setSelectedFrame(frameId) {
      if (!frameId || !MECH_FRAMES[frameId]) return false;
      profile.selectedFrameId = frameId;
      saveIronreefProfile(profile);
      renderMechBay();
      return true;
    },
    setSelectedLivery(liveryId) {
      const liveries = getMechLiveries();
      if (!liveryId || (Object.keys(liveries).length && !liveries[liveryId])) return false;
      profile.selectedLiveryId = liveryId;
      if (!profile.unlockedLiveries.includes(liveryId)) profile.unlockedLiveries.push(liveryId);
      saveIronreefProfile(profile);
      renderMechBay();
      return true;
    },
    unlockLivery(liveryId) {
      if (!liveryId) return false;
      if (!profile.unlockedLiveries.includes(liveryId)) {
        profile.unlockedLiveries.push(liveryId);
        saveIronreefProfile(profile);
        return true;
      }
      return false;
    },
    importSaveJson(rawText) {
      const parsed = importProfileJson(rawText);
      if (!parsed.ok) return parsed;
      saveIronreefProfile(parsed.data);
      Object.assign(profile, loadIronreefProfile());
      renderTitleOperationPill();
      renderMechBay();
      renderPauseOptions();
      onSettingsChange(getProfileSnapshot());
      return { ok: true, profile: getProfileSnapshot() };
    },
    getI18nState: () => ({ locale: getLocale(), dir: getTextDir() }),
    getFlashGuardState: () => flashGuard.getState(),

    setInviteRoomParams({ roomCode = '', mode = 'coop_pve', operationId = '' } = {}) {
      const ops = getExpeditionOperations();
      if (operationId && ops[operationId]) {
        profile.selectedOperationId = operationId;
        selectedMode = ops[operationId].mode || mode;
        saveIronreefProfile(profile);
        renderTitleOperationPill();
      } else if (mode && MATCH_MODES[mode]) {
        setModeUi(mode);
      }
      if (roomCode) {
        const cleanCode = String(roomCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        joinInput.value = cleanCode;
        titleDock?.syncRoomState?.({ roomCode: cleanCode, mode: selectedMode });
      }
    },

    /**
     * Unlock a Black-Box Codex entry and persist it into localStorage.
     */
    unlockCodex(codexId) {
      const codex = getBlackBoxCodex();
      if (!codexId || !codex[codexId]) return false;
      if (profile.unlockedCodex.includes(codexId)) return false;
      profile.unlockedCodex.push(codexId);
      saveIronreefProfile(profile);
      renderMechBay();
      return true;
    },

    /**
     * Immediate 1-click dive start for automated ?agent=1 QA without mouse choreography.
     */
    startImmediateForAgent(mode = 'coop_pve') {
      selectedMode = mode;
      launchDive(mode, '');
    },

    /**
     * Bank salvaged credits into persistent localStorage after extraction / match end.
     */
    bankSalvage(amount) {
      const add = Math.max(0, Math.round(Number(amount) || 0));
      if (add <= 0) return profile.salvageBank;
      profile.salvageBank += add;
      saveIronreefProfile(profile);
      renderTitleOperationPill();
      renderMechBay();
      return profile.salvageBank;
    },

    applySinkPurchase(salvageBank, sinkInventory, v12Patch = null) {
      if (salvageBank != null && Number.isFinite(Number(salvageBank))) profile.salvageBank = Math.max(0, Math.round(Number(salvageBank)));
      if (sinkInventory && typeof sinkInventory === 'object') profile.sinkInventory = { ...sinkInventory };
      if (v12Patch && typeof v12Patch === 'object') {
        if (v12Patch.upgrades) profile.upgrades = normalizeCoreUpgrades(v12Patch.upgrades);
        if (v12Patch.frameMasteryXp) profile.frameMasteryXp = normalizeFrameMasteryXp(v12Patch.frameMasteryXp);
        if (v12Patch.unlockedMods) profile.unlockedMods = { ...v12Patch.unlockedMods };
        if (v12Patch.equippedModByFrame) profile.equippedModByFrame = { ...v12Patch.equippedModByFrame };
        if (Array.isArray(v12Patch.unlockedLiveries)) profile.unlockedLiveries = Array.from(new Set(v12Patch.unlockedLiveries));
      }
      saveIronreefProfile(profile);
      renderTitleOperationPill();
      renderMechBay();
    },

    saveV8Campaign(v8State) {
      profile.v8Campaign = v8State ? normalizeV8SaveState(v8State) : null;
      return saveIronreefProfile(profile);
    },

    /**
     * Update live connected peer roster & ping badge in Online Room + Gameplay HUD.
     */
    updateOnlineRoster(roster = [], status = null) {
      const listEl = onlineBlade.querySelector('#ir-roster-list');
      if (listEl && Array.isArray(roster)) {
        listEl.innerHTML = roster
          .map((r) => {
            const teamCol = r.team === 'bravo' ? '#F59E0B' : '#22D3EE';
            const tag = r.isHuman ? (r.pingMs > 0 ? `${r.pingMs}MS` : 'HUMAN') : 'AI';
            return `<div class="ir-roster-item"><span style="color:${teamCol};">${stripNonAsciiEmoji(r.name).slice(0, 18)}</span><span style="color:#94A3B8;">${tag}</span></div>`;
          })
          .join('');
      }
      if (status) {
        const netTag = hudEl.querySelector('#ir-net-tag');
        if (netTag) {
          if (status.roomCode) {
            netTag.textContent = status.pingMs > 0 ? `${status.roomCode} ${status.pingMs}MS` : status.roomCode;
          } else {
            netTag.textContent = '';
          }
        }
        const icePill = onlineBlade.querySelector('#ir-ice-status-pill');
        const iceLbl = status.iceStatus || (status.transport === 'broadcast' ? 'LOCAL TAB' : status.connected ? 'DIRECT P2P' : 'OFFLINE');
        if (icePill) {
          icePill.textContent = iceLbl;
          icePill.dataset.state = iceLbl;
        }
        const transportTag = onlineBlade.querySelector('#ir-room-transport-tag');
        if (transportTag) {
          const mapLbl = {
            webrtc: 'WEBRTC P2P',
            hybrid: 'HYBRID P2P',
            broadcast: 'LOCAL TAB',
            offline: 'OFFLINE',
          };
          const transportLbl = mapLbl[status.transport] || String(status.transport || 'OFFLINE').toUpperCase();
          transportTag.textContent = transportLbl;
          transportTag.style.color = status.connected ? '#22D3EE' : '#94A3B8';
          transportTag.style.display = transportLbl && transportLbl !== iceLbl && transportLbl !== 'OFFLINE' ? 'inline' : 'none';
        }
        const pingBadge = onlineBlade.querySelector('#ir-room-ping-badge');
        if (pingBadge && status.roomCode) {
          pingBadge.textContent =
            status.role === 'host'
              ? `${status.peerCount}/4`
              : status.pingMs > 0
                ? `${status.pingMs}MS`
                : 'LINKED';
          titleDock?.syncRoomState?.({ roomCode: status.roomCode, mode: selectedMode });
        }
      }
    },

    /**
     * Per-frame Gameplay HUD update from deterministic match state + projected lock reticle,
     * contextual boss bar, thin-line 3D-to-screen world markers, and incoming threat tick.
     */
    updateHud({
      player,
      state,
      lockScreenPos = null, // { visible, x, y, resonancePct, resonanceRatio, staggered }
      bearingBlips = [], // Array<{ relAngleRad, kind: 'alpha'|'bravo'|'boss'|'leviathan'|'salvage'|'enemy', alpha, strength }>
      bossHud = null, // { visible, name, hp, maxHp, hpRatio, phase, vortexActive }
      worldMarkers = [], // Array<{ visible, x, y, progress, label, kind, color }> (max 4)
      incomingThreatAngleRad = null,
      inLookDevMode = false,
      fps = 60,
    } = {}) {
      if (!player || !state) return;

      // Lazy cache all HUD DOM references once (zero per-frame querySelector overhead)
      const c = hudEl._c || (hudEl._c = {
        hullFill: hudEl.querySelector('#ir-hull-fill'),
        hullTrail: hudEl.querySelector('#ir-hull-trail'),
        hullNum: hudEl.querySelector('#ir-hull-num'),
        capFill: hudEl.querySelector('#ir-cap-fill'),
        capNum: hudEl.querySelector('#ir-cap-num'),
        alphaEl: hudEl.querySelector('#ir-score-alpha'),
        bravoEl: hudEl.querySelector('#ir-score-bravo'),
        cargoEl: hudEl.querySelector('#ir-cargo-val'),
        depthFill: hudEl.querySelector('#ir-depth-fill'),
        depthVal: hudEl.querySelector('#ir-depth-val'),
        depthLimit: hudEl.querySelector('#ir-depth-limit'),
        aimEl: hudEl.querySelector('#ir-aim-reticle'),
        hdgEl: hudEl.querySelector('#ir-hdg-val'),
        blipsGroup: hudEl.querySelector('#ir-hydro-blips'),
        bossBar: hudEl.querySelector('#ir-boss-bar'),
        bossName: hudEl.querySelector('#ir-boss-name'),
        bossVortex: hudEl.querySelector('#ir-boss-vortex'),
        bossSeg0: hudEl.querySelector('#ir-boss-seg-0'),
        bossSeg1: hudEl.querySelector('#ir-boss-seg-1'),
        bossSeg2: hudEl.querySelector('#ir-boss-seg-2'),
        markersRoot: hudEl.querySelector('#ir-world-markers'),
        ctxPromptEl: hudEl.querySelector('#ir-ctx-prompt'),
        bellPromptEl: hudEl.querySelector('#ir-divebell-prompt'),
        fpsPill: hudEl.querySelector('#ir-fps-pill'),
        wMarkers: [0, 1, 2, 3].map((i) => {
          const slot = hudEl.querySelector(`#ir-wmarker-${i}`);
          return slot ? { slot, arc: slot.querySelector('.ir-wm-arc'), dot: slot.querySelector('.ir-wm-dot'), lbl: slot.querySelector('.ir-wmarker-lbl') } : null;
        }),
      });

      // 1. Hull Bar + 450ms white delayed lag-damage trail + Capacitor Bar
      const hpPct = Math.max(0, Math.min(100, (player.hp / Math.max(player.maxHp, 1)) * 100));
      const { hullFill, hullTrail, hullNum, capNum } = c;
      hullFill.style.width = `${hpPct.toFixed(1)}%`;
      if (hullNum) hullNum.textContent = String(Math.max(0, Math.round(player.hp)));
      hullFill.dataset.low = String(hpPct < 28);
      if (hpPct < lastHpPct) {
        if (trailTimer) clearTimeout(trailTimer);
        trailTimer = setTimeout(() => {
          hullTrail.style.width = `${hpPct.toFixed(1)}%`;
        }, 150);
      } else {
        hullTrail.style.width = `${hpPct.toFixed(1)}%`;
      }
      lastHpPct = hpPct;

      const spec = MECH_FRAMES[player.frameId] || MECH_FRAMES.breaker;
      const maxCap = Math.max(Number(player.maxCapacitor) || spec.maxCapacitor || 100, 1);
      const capPct = Math.max(0, Math.min(100, (player.capacitor / maxCap) * 100));
      c.capFill.style.width = `${capPct.toFixed(1)}%`;
      if (capNum) capNum.textContent = `${Math.round(capPct)}%`;

      // 2. Compact Salvage Score + Unbanked Cargo + 3 Inline SVG Reinforcement Pips
      const { alphaEl, bravoEl, cargoEl } = c;
      const targetSalvage = state.targetSalvage || MATCH_MODES[state.mode]?.targetSalvage || 2200;
      const isEndless = state.operationId === 'endless_abyss';
      const bankCr = Math.max(0, Math.round(Number(profile?.salvageBank) || 0));
      const carriedCr = Math.max(0, Math.round(Number(player?.carriedSalvage) || 0));
      alphaEl.textContent = isEndless
        ? `TIER ${state.threatTier || 1} · ${Math.round(state.teamScores?.alpha || 0)} CR`
        : state.mode === 'pvpve_2v2'
          ? `ALPHA ${Math.round(state.teamScores?.alpha || 0)}/${targetSalvage}`
          : state.v8Campaign?.active
            ? carriedCr > 0 ? `BANK ${bankCr} · +${carriedCr} CR` : `BANK ${bankCr} CR`
            : `VITALS · ${Math.round(state.teamScores?.alpha || 0)} CR`;
      if (state.mode === 'pvpve_2v2') {
        bravoEl.style.display = 'inline';
        bravoEl.textContent = `BRV ${Math.round(state.teamScores?.bravo || 0)}`;
      } else {
        bravoEl.style.display = 'none';
      }

      if (cargoEl) {
        const carried = Math.max(0, Math.round(player.carriedSalvage || 0));
        if (carried > 0) {
          cargoEl.style.display = 'inline';
          cargoEl.textContent = `+${carried}`;
        } else {
          cargoEl.style.display = 'none';
          cargoEl.textContent = '+0';
        }
      }
      const teamKey = player.team || 'alpha';
      const reinforceCount = state.reinforcements?.[teamKey] ?? 3;
      renderReinforcePips(reinforceCount);

      // 3. Right-edge Depth / Crush Pressure Altimeter + Crush Pressure Vignette
      const hasAegis = Array.isArray(player.equippedMods) && player.equippedMods.includes('goliath_aegis_bulwark');
      const ratedDepth = Number.isFinite(player.effectiveRatedDepthM)
        ? player.effectiveRatedDepthM
        : ((Number.isFinite(player._openWorldRatedDepthM) ? player._openWorldRatedDepthM : spec.ratedDepthM) + (player.upgrades?.pressure_hull || 0) * 95 + (hasAegis ? 120 : 0));
      const depthM = Math.max(0, Math.round(player.depthM || Math.max(0, -(player.pos?.[1] || 0))));
      const maxScale = Math.max(600, ratedDepth * 1.25);
      const depthPct = Math.max(2, Math.min(100, (depthM / maxScale) * 100));
      const limitPct = Math.max(10, Math.min(95, (ratedDepth / maxScale) * 100));
      const { depthFill, depthVal, depthLimit, aimEl } = c;
      const limitStr = `${limitPct.toFixed(1)}%`;
      if (hudEl._lastLimitStr !== limitStr) { hudEl._lastLimitStr = limitStr; depthLimit.style.top = limitStr; }
      const fillStr = `${depthPct.toFixed(1)}%`;
      if (hudEl._lastFillStr !== fillStr) { hudEl._lastFillStr = fillStr; depthFill.style.height = fillStr; }

      let depthState = 'safe';
      if (player.crushStress > 0.02 || depthM > ratedDepth) depthState = 'crush';
      else if (depthM >= ratedDepth * 0.82) depthState = 'warn';
      if (hudEl._lastDepthState !== depthState) {
        hudEl._lastDepthState = depthState;
        depthVal.dataset.state = depthState;
        depthFill.style.background =
          depthState === 'crush' ? '#EF4444' : depthState === 'warn' ? '#F59E0B' : '#22D3EE';
      }
      const depthTxt = `-${String(depthM).padStart(3, '0')}M`;
      if (hudEl._lastDepthTxt !== depthTxt) { hudEl._lastDepthTxt = depthTxt; depthVal.textContent = depthTxt; }

      const vigEl = hitVignetteEl;
      if (vigEl && hitVigFlashAlpha <= 0.01) {
        const crushAlpha =
          !inLookDevMode && screen === 'PLAYING' && profile.screenShake > 0.01
            ? Math.min(0.75, Math.max(0, (player.crushStress || 0) * 0.82)) * profile.screenShake
            : 0;
        const nextVigOp = crushAlpha > 0.02 ? crushAlpha.toFixed(2) : '0';
        if (hudEl._lastVigOp !== nextVigOp) {
          hudEl._lastVigOp = nextVigOp;
          if (crushAlpha > 0.02) {
            vigEl.style.background = 'radial-gradient(ellipse at center, transparent 52%, rgba(239, 68, 68, 0.62) 100%)';
          }
          vigEl.style.opacity = nextVigOp;
        }
      }
      if (aimEl) {
        const nextAimDisp = !inLookDevMode && screen === 'PLAYING' ? 'block' : 'none';
        if (hudEl._lastAimDisp !== nextAimDisp) { hudEl._lastAimDisp = nextAimDisp; aimEl.style.display = nextAimDisp; }
      }

      // 4. Top-edge Scrolling Cardinal & Degree Bearing Compass Tape (dirty-checked!)
      const deg = ((Math.round((-(player.yaw || 0) * 180) / Math.PI) % 360) + 360) % 360;
      const { hdgEl, blipsGroup, bossBar } = c;
      if (hdgEl && hudEl._lastDeg !== deg) hdgEl.textContent = String(deg).padStart(3, '0');
      if (blipsGroup) {
        const bKey = `${deg}|${bearingBlips.length}|${bearingBlips.slice(0, 6).map((b) => `${b.kind}:${Math.round((b.relAngleRad || 0) * 18)}`).join(',')}`;
        if (bKey !== hudEl._lastBlipsKey) {
          hudEl._lastBlipsKey = bKey;
          blipsGroup.innerHTML = buildCardinalCompassSvg(deg, bearingBlips);
        }
      }
      hudEl._lastDeg = deg;

      // 4b. Contextual Charybdis 3-Phase Boss Bar (hidden unless bossHud active & !inLookDevMode)
      if (bossBar) {
        if (bossHud && bossHud.visible !== false && !inLookDevMode && screen === 'PLAYING') {
          bossBar.style.display = 'flex';
          const nameEl = c.bossName;
          if (nameEl) {
            const cleanName = stripNonAsciiEmoji(bossHud.name || 'CHARYBDIS')
              .toUpperCase()
              .split(/\s+/)
              .slice(0, 2)
              .join(' ');
            nameEl.textContent = cleanName || 'CHARYBDIS';
          }
          const vortexEl = c.bossVortex;
          if (vortexEl) {
            vortexEl.style.display = bossHud.vortexActive ? 'inline' : 'none';
          }
          const ratio = Math.max(
            0,
            Math.min(1, bossHud.hpRatio ?? (bossHud.hp || 0) / Math.max(1, bossHud.maxHp || 2800))
          );
          const s0 = Math.max(0, Math.min(1, ratio / 0.3)) * 100;
          const s1 = Math.max(0, Math.min(1, (ratio - 0.3) / 0.35)) * 100;
          const s2 = Math.max(0, Math.min(1, (ratio - 0.65) / 0.35)) * 100;
          c.bossSeg0.style.width = `${s0.toFixed(1)}%`;
          c.bossSeg1.style.width = `${s1.toFixed(1)}%`;
          c.bossSeg2.style.width = `${s2.toFixed(1)}%`;
        } else {
          bossBar.style.display = 'none';
        }
      }

      // 4c. Thin-Line 3D-to-Screen SVG World Markers (strictly hidden in LookDev or non-PLAYING)
      const markersRoot = c.markersRoot;
      if (markersRoot) {
        const allowMarkers = !inLookDevMode && screen === 'PLAYING' && Array.isArray(worldMarkers) && worldMarkers.length > 0;
        if (!allowMarkers) {
          markersRoot.style.display = 'none';
        } else {
          const kindColors = {
            vault: '#14B8A6',
            extraction: '#22D3EE',
            lift: '#22D3EE',
            reboot: '#F59E0B',
            ally: '#F59E0B',
            drop: '#FBBF24',
            salvage: '#FBBF24',
            mine: '#EF4444',
            threat: '#EF4444',
          };
          let visibleCount = 0;
          const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
          const vh = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;
          const isMob = vw <= 640;
          const nowRectMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
          let szRect = hudEl._cachedSzRect;
          if (!szRect || hudEl._cachedSzW !== vw || hudEl._cachedSzH !== vh || nowRectMs - (hudEl._cachedSzAt || 0) > 400) {
            szRect = hudEl.getBoundingClientRect ? hudEl.getBoundingClientRect() : { left: 0, top: 0, right: vw, bottom: vh, width: vw, height: vh };
            hudEl._cachedSzRect = szRect;
            hudEl._cachedSzW = vw;
            hudEl._cachedSzH = vh;
            hudEl._cachedSzAt = nowRectMs;
          }
          const szLeft = szRect.width > 80 ? szRect.left : 0;
          const szTop = szRect.height > 80 ? szRect.top : 0;
          const szRight = szRect.width > 80 ? szRect.right : vw;
          const szBottom = szRect.height > 80 ? szRect.bottom : vh;
          const szW = Math.max(1, szRight - szLeft);
          const szH = Math.max(1, szBottom - szTop);
          const minX = Math.round(szLeft + (isMob ? 48 : 54));
          const maxX = Math.max(minX + 40, Math.round(szRight - (isMob ? 56 : 130)));
          const minY = Math.round(szTop + 88);
          const maxY = Math.max(minY + 40, Math.round(szBottom - (isMob ? 230 : 112)));
          const rawCandidates = [];
          for (let i = 0; i < 4; i++) {
            const m = worldMarkers[i];
            if (m && m.visible !== false && Number.isFinite(m.x) && Number.isFinite(m.y)) {
              let mx = Math.max(minX, Math.min(maxX, m.x));
              let my = Math.max(minY, Math.min(maxY, m.y));
              if (isMob && mx >= vw * 0.22 && mx <= vw * 0.80 && my >= vh * 0.32 && my <= vh * 0.84) {
                mx = Math.round(vw * 0.18);
                my = Math.round(vh * 0.30) + i * 54;
              }
              rawCandidates.push({ id: i, origIndex: i, x: mx, y: my, width: 88, height: 58 });
            }
          }
          let obstacles = hudEl._cachedObs;
          if (!obstacles || nowRectMs - (hudEl._cachedObsAt || 0) > 250) {
            obstacles = [];
            const ctxPromptEl = c.ctxPromptEl;
            if (ctxPromptEl && Number(ctxPromptEl.style.opacity || 0) > 0.05 && ctxPromptEl.getBoundingClientRect) {
              const r = ctxPromptEl.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) obstacles.push({ x: r.left + r.width * 0.5, y: r.top + r.height * 0.5, width: r.width, height: r.height });
            }
            const bellPromptEl = c.bellPromptEl;
            if (bellPromptEl && bellPromptEl.style.display !== 'none' && bellPromptEl.getBoundingClientRect) {
              const r = bellPromptEl.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) obstacles.push({ x: r.left + r.width * 0.5, y: r.top + r.height * 0.5, width: r.width, height: r.height });
            }
            hudEl._cachedObs = obstacles;
            hudEl._cachedObsAt = nowRectMs;
          }
          const hudExclRects = collectActiveHudExclusionRects(document).map((r) => ({
            left: r.left - szLeft,
            top: r.top - szTop,
            right: r.right - szLeft,
            bottom: r.bottom - szTop,
          }));
          const solved = resolveHudMarkerOverlaps(rawCandidates, obstacles, { width: vw, height: vh, minX, maxX, minY, maxY });
          const solvedByIdx = new Map(solved.map((s) => [s.origIndex, s]));
          for (let i = 0; i < 4; i++) {
            const wm = c.wMarkers[i];
            if (!wm) continue;
            const { slot, arc, dot, lbl } = wm;
            const m = worldMarkers[i];
            const pos = solvedByIdx.get(i);
            if (m && pos && m.visible !== false) {
              const exLocal = applyHudExclusion(pos.x - szLeft, pos.y - szTop, 92, 62, hudExclRects, szW, szH, 14);
              if (exLocal.hidden) { slot.style.display = 'none'; continue; }
              const clampedX = Math.max(Math.round(szLeft + 48), Math.min(Math.round(szRight - 48), Math.round(exLocal.x + szLeft)));
              const clampedY = Math.max(Math.round(szTop + 84), Math.min(Math.round(szBottom - 96), Math.round(exLocal.y + szTop)));
              visibleCount++;
              slot.style.display = 'block';
              slot.style.left = `${Math.round(clampedX - szLeft)}px`;
              slot.style.top = `${Math.round(clampedY - szTop)}px`;
              const col = m.color || kindColors[m.kind] || '#22D3EE';
              const prog = Math.max(0, Math.min(1, Number(m.progress) || 0));
              if (arc) {
                arc.setAttribute('stroke', col);
                arc.setAttribute('stroke-dasharray', `${Math.round(prog * 113)} 114`);
              }
              if (dot) dot.setAttribute('fill', col);
              if (lbl) {
                const tag = stripNonAsciiEmoji(m.label || '')
                  .toUpperCase()
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .join(' ');
                lbl.textContent = tag;
              }
            } else {
              slot.style.display = 'none';
            }
          }
          markersRoot.style.display = visibleCount > 0 ? 'block' : 'none';
        }
      }

      // 5. v3 Core-6 SVG Ability Dock, Shelf & Cursed Relic Pill, and Center Lock-On Diamond Reticle
      v3HudCtrl.updateCore6Dock({ player, spec, lockScreenPos });
      v3HudCtrl.updateShelfAndRelicPill({ player, state, inLookDevMode, screen });
      v3HudCtrl.updateCenterReticle({ player, lockScreenPos, incomingThreatAngleRad, inLookDevMode, screen });

      // 7. Optional FPS Overlay
      if (showFps && c.fpsPill) {
        c.fpsPill.textContent = `${Math.round(fps)} FPS`;
      }
    },

    showMatchResult({
      victory = true,
      operationId = profile.selectedOperationId,
      salvageEarned = 0,
      contractBonus = 0,
      contractCompleted = false,
      maxDepthM = 0,
      breachRips = 0,
      kills = 0,
      hydroGrazes = 0,
      leviathanSlain = false,
      reinforcementsLeft = 3,
      timeSec = 180,
      newlyUnlockedCodex = [],
    } = {}) {
      const ops = getExpeditionOperations();
      const op = ops[operationId] || getSelectedOperation();
      const earned = Math.max(0, Math.round(Number(salvageEarned) || 0));
      const bonus = Math.max(0, Math.round(Number(contractBonus) || 0));
      const totalAdd = earned + bonus;
      this.bankSalvage(totalAdd);

      // Persist Career Progression, Operation Completion, Best Grade & Pilot Rank XP
      profile.totalSalvageEarned = (profile.totalSalvageEarned || 0) + totalAdd;
      const cs = profile.careerStats || (profile.careerStats = {});
      cs.dives = (cs.dives || 0) + 1;
      if (victory) cs.victories = (cs.victories || 0) + 1;
      cs.kills = (cs.kills || 0) + Math.max(0, Math.round(kills));
      cs.breachRips = (cs.breachRips || 0) + Math.max(0, Math.round(breachRips));
      cs.hydroGrazes = (cs.hydroGrazes || 0) + Math.max(0, Math.round(hydroGrazes));
      if (leviathanSlain) cs.leviathansSlain = (cs.leviathansSlain || 0) + 1;
      cs.maxDepthM = Math.max(cs.maxDepthM || 0, Math.round(maxDepthM));
      if (op?.id === 'endless_abyss') {
        cs.endlessBestSalvage = Math.max(cs.endlessBestSalvage || 0, earned);
      }

      const rawGrade = computeDebriefGrade({
        victory,
        salvageEarned: earned,
        contractCompleted: contractCompleted || bonus > 0,
        breachRips,
        hydroGrazes,
        leviathanSlain,
        reinforcementsLeft,
      });
      const gradeLetter = typeof rawGrade === 'string' ? rawGrade : rawGrade?.grade || 'C';
      const gradeOrder = { S: 4, A: 3, B: 2, C: 1 };
      if (victory && op?.id) {
        if (!profile.completedOperations.includes(op.id)) {
          profile.completedOperations.push(op.id);
        }
        const prev = profile.bestGrades[op.id];
        if (!prev || (gradeOrder[gradeLetter] || 0) > (gradeOrder[prev] || 0)) {
          profile.bestGrades[op.id] = gradeLetter;
        }
        if (op.id === 'op_3_charybdis_abyss' && !profile.unlockedLiveries.includes('coral_vanguard')) {
          profile.unlockedLiveries.push('coral_vanguard');
        }
      }
      try {
        const achRes = evaluateAchievements(
          profile.careerStats,
          { victory, breachRips, kills, hydroGrazes, leviathanSlain, maxDepthM, timeSec, reinforcementsLeft, grade: gradeLetter },
          profile.unlockedAchievements || []
        );
        if (Array.isArray(achRes?.unlockedIds)) {
          profile.unlockedAchievements = achRes.unlockedIds;
        } else if (Array.isArray(achRes)) {
          const cur = new Set(profile.unlockedAchievements || []);
          for (const item of achRes) cur.add(typeof item === 'string' ? item : item?.id);
          profile.unlockedAchievements = Array.from(cur).filter(Boolean);
        }
      } catch (_) {}
      saveIronreefProfile(profile);
      renderTitleOperationPill();

      const rankInfo = getPilotRankInfo(profile.totalSalvageEarned);
      resultBlade.querySelector('#ir-res-kicker').textContent = victory ? 'EXTRACTION COMPLETE' : 'SQUAD HULLS LOST';
      resultBlade.querySelector('#ir-res-title').textContent = victory ? 'VICTORY' : 'DEFEAT';
      const opEl = resultBlade.querySelector('#ir-res-op');
      if (opEl) opEl.textContent = `${op?.code || 'OP'} · ${op?.label || op?.title || 'EXPEDITION'}`;
      const gradeEl = resultBlade.querySelector('#ir-res-grade');
      if (gradeEl) {
        gradeEl.textContent = gradeLetter;
        gradeEl.dataset.grade = gradeLetter;
      }
      resultBlade.querySelector('#ir-res-salvage').textContent = `+${earned}`;
      const bonusEl = resultBlade.querySelector('#ir-res-bonus');
      if (bonusEl) bonusEl.textContent = `+${bonus}`;
      resultBlade.querySelector('#ir-res-rips').textContent = `${Math.round(kills)} / ${Math.round(breachRips)}`;
      resultBlade.querySelector('#ir-res-depth').textContent = `${Math.round(hydroGrazes)} / ${Math.round(maxDepthM)}M`;
      const rankEl = resultBlade.querySelector('#ir-res-rank');
      if (rankEl) rankEl.textContent = `RANK ${rankInfo.rank} · ${rankInfo.title}`;
      const xpFill = resultBlade.querySelector('#ir-res-xp-fill');
      if (xpFill) xpFill.style.width = `${Math.round((rankInfo.progress01 || 0) * 100)}%`;

      const codexEl = resultBlade.querySelector('#ir-res-codex');
      if (codexEl) {
        if (Array.isArray(newlyUnlockedCodex) && newlyUnlockedCodex.length > 0) {
          codexEl.style.display = 'block';
          codexEl.textContent = `DECRYPTED BLACK-BOX: ${newlyUnlockedCodex.length} NEW LOG${newlyUnlockedCodex.length > 1 ? 'S' : ''}`;
        } else {
          codexEl.style.display = 'none';
        }
      }

      // Show NEXT OPERATION CTA when winning Campaign OP 01 -> OP 02 -> OP 03 -> OP 04
      nextResultOpId = null;
      if (victory && op?.id === 'op_1_sunlit_shelf') nextResultOpId = 'op_2_dreadnought_purge';
      else if (victory && op?.id === 'op_2_dreadnought_purge') nextResultOpId = 'op_3_charybdis_abyss';
      else if (victory && op?.id === 'op_3_charybdis_abyss') nextResultOpId = 'op_4_apex_boss_raid';
      const nextBtn = resultBlade.querySelector('#ir-res-next');
      if (nextBtn) {
        if (nextResultOpId && ops[nextResultOpId]) {
          nextBtn.style.display = 'flex';
          nextBtn.querySelector('span').textContent = `NEXT: ${ops[nextResultOpId].code}`;
        } else {
          nextBtn.style.display = 'none';
        }
      }

      setScreen('RESULT');
    },

    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      if (typeof document !== 'undefined') {
        document.removeEventListener('fullscreenchange', onFullscreenChange);
      }
      if (promptTimer) clearTimeout(promptTimer);
      if (trailTimer) clearTimeout(trailTimer);
      if (hitmarkerTimer) clearTimeout(hitmarkerTimer);
      if (recoilTimer) clearTimeout(recoilTimer);
      if (hitVigTimer) clearTimeout(hitVigTimer);
      if (resetConfirmTimer) clearTimeout(resetConfirmTimer);
      for (const s of dmgPool) if (s.timer) clearTimeout(s.timer);
      modalFocus.detach();
      titleDock?.destroy?.();
      hitVignetteEl?.remove?.();
      hudEl.remove();
      root.remove();
    },
    getRootEl: () => root,
  };
}
