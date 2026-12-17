// First-Class AAA Tactical-SciFi Left-Blade UI & <=18% Corner Gameplay HUD for Ironreef: Deepwater Mech-Breaker
// Built atop createAAAStudioUISystem() (../engine/aaa_ui_ux_studio_kit.mjs) with tactical_scifi tokens:
//   - Orbitron display headers + Chakra Petch tabular numerals
//   - -4deg chamfered obsidian plates (#070B12 @ 84%), #22D3EE cyan & #F59E0B amber accents
//   - ZERO emojis, ZERO prose paragraphs, ZERO center-zone opaque HUD boxes, ZERO pointer-lock traps
//   - Strict <= 18% HUD screen coverage, <= 28 HUD words, <= 6 words per HUD element
//   - Responsive 390x844 mobile portrait dual-stick touch overlay (>= 48px buttons above 60px bottom safe area)

import { createAAAStudioUISystem } from '../engine/aaa_ui_ux_studio_kit.mjs';
import { MATCH_MODES, MECH_FRAMES, SALVAGE_UPGRADES } from '../sim/constants.mjs';

const STORAGE_KEY = 'ironreef_profile_v1';

const DEFAULT_PROFILE = Object.freeze({
  salvageBank: 450,
  selectedFrameId: 'breaker',
  upgrades: {
    pressure_hull: 0,
    cavitation_jets: 0,
    resonance_winch: 0,
  },
  highVisibility: false,
  fpsOverlay: false,
  quality: 'auto',
  volume: 0.85,
  touchMode: 'auto', // 'auto' | 'on' | 'off'
});

const stripNonAsciiEmoji = (s) =>
  String(s || '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .trim();

export function loadIronreefProfile() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return structuredClone(DEFAULT_PROFILE);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_PROFILE);
    const parsed = JSON.parse(raw);
    return {
      salvageBank: Math.max(0, Number(parsed?.salvageBank ?? DEFAULT_PROFILE.salvageBank) || 0),
      selectedFrameId: MECH_FRAMES[parsed?.selectedFrameId] ? parsed.selectedFrameId : 'breaker',
      upgrades: {
        pressure_hull: Math.max(0, Math.min(4, Number(parsed?.upgrades?.pressure_hull) || 0)),
        cavitation_jets: Math.max(0, Math.min(4, Number(parsed?.upgrades?.cavitation_jets) || 0)),
        resonance_winch: Math.max(0, Math.min(4, Number(parsed?.upgrades?.resonance_winch) || 0)),
      },
      highVisibility: !!parsed?.highVisibility,
      fpsOverlay: !!parsed?.fpsOverlay,
      quality: ['auto', 'ultra', 'high', 'balanced'].includes(parsed?.quality) ? parsed.quality : 'auto',
      volume: Math.max(0, Math.min(1, Number(parsed?.volume ?? 0.85))),
      touchMode: ['auto', 'on', 'off'].includes(parsed?.touchMode) ? parsed.touchMode : 'auto',
    };
  } catch (_) {
    return structuredClone(DEFAULT_PROFILE);
  }
}

export function saveIronreefProfile(profile) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch (_) {
    return false;
  }
}

export function getUpgradeCost(upgradeId, currentTier) {
  const spec = SALVAGE_UPGRADES[upgradeId];
  if (!spec) return 9999;
  return Math.round(spec.baseCost * (1 + currentTier * 0.65));
}

// Custom inline SVG vector skill & reticle icons (zero emojis)
export const IRONREEF_SVG_ICONS = Object.freeze({
  autocannon:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M4 17L10 11M7 20L13 14"/><path d="M12 9L19 2M15 12L22 5"/><circle cx="19" cy="5" r="1.5" fill="currentColor"/></svg>',
  harpoon:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M4 20L19 5"/><path d="M13 5H19V11"/><path d="M9 11L13 15"/><circle cx="5" cy="19" r="2"/></svg>',
  sonar:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4"/><path d="M19.1 4.9a10 10 0 0 1 0 14.2"/><path d="M4.9 19.1a10 10 0 0 1 0-14.2"/></svg>',
  torpedo:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter"><path d="M4 15L9 10L19 5L14 15L9 20L7 17L4 15Z"/><path d="M12 12L15 9"/><path d="M3 21L6 18"/></svg>',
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
  ['SURGE / STRAFE', 'W A S D'],
  ['ASCEND / DIVE', 'SPACE / CTRL'],
  ['HYDRO-BOOST', 'SHIFT'],
  ['AUTOCANNON', 'LMB'],
  ['HARPOON / RIP', 'RMB'],
  ['ACTIVE SONAR', 'Q'],
  ['TORPEDO SALVO', 'E'],
  ['FLOODLIGHTS', 'F'],
  ['MOOD CYCLE', 'T'],
  ['PAUSE / MENU', 'ESC'],
];

/**
 * Create the complete Ironreef tactical-sci-fi Left-Blade UI, <=18% Corner HUD,
 * persistent Mech Bay upgrades, Online Room drawer, Esc Pause/Accessibility blade,
 * and responsive 390x844 mobile dual-stick touch controls.
 */
export function createIronreefUI({
  onStartDive = () => {},
  onSelectMech = () => {},
  onUpgradesChanged = () => {},
  onHostRoom = async () => ({ ok: true, roomCode: 'K7M4' }),
  onJoinRoom = async () => ({ ok: false }),
  onLeaveRoom = () => {},
  onModeChange = () => {},
  onQualityChange = () => {},
  onVolumeChange = () => {},
  onHighVisibilityChange = () => {},
  onFpsToggle = () => {},
  onPauseChange = () => {},
  onReturnToTitle = () => {},
  onUiSound = () => {},
} = {}) {
  const profile = loadIronreefProfile();
  let screen = 'TITLE'; // 'TITLE' | 'MECH_BAY' | 'ONLINE' | 'PLAYING' | 'PAUSED' | 'RESULT'
  let previousScreen = 'TITLE';
  let selectedMode = 'coop_pve';
  let pauseTab = 'SYSTEM';
  let activeRoomCode = '';
  let isRoomHost = false;
  let showFps = false; // Always OFF by default in player mode
  let promptTimer = null;
  let lastHpPct = 100;
  let trailTimer = null;

  // Mobile dual-stick touch state polled by main loop
  const touchState = {
    surge: 0,
    strafe: 0,
    heave: 0,
    yawDelta: 0,
    pitchDelta: 0,
    boost: false,
    firePrimary: false,
    fireHarpoon: false,
    fireTorpedo: false,
    fireSonar: false,
  };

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
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .ir-kicker {
        font-family: 'Orbitron', sans-serif;
        font-size: 11px;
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
        color: #FFFFFF;
        transform: skewX(-4deg) translateX(6px);
      }
      .ir-btn[data-primary="true"] {
        border-color: rgba(245, 158, 11, 0.65);
        border-left-color: #F59E0B;
        background: linear-gradient(90deg, rgba(245, 158, 11, 0.24), rgba(7, 11, 18, 0.92));
        color: #FFFFFF;
      }
      .ir-btn[data-primary="true"]:hover {
        border-color: #F59E0B;
        background: linear-gradient(90deg, rgba(245, 158, 11, 0.38), rgba(7, 11, 18, 0.96));
      }
      .ir-btn-sm {
        padding: 8px 12px;
        font-size: 12px;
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
        aspect-ratio: 1 / 1;
        object-fit: cover;
        object-position: center 15%;
        background: #091322;
      }
      .ir-mech-card-lbl {
        padding: 4px 6px;
        font-family: 'Orbitron', sans-serif;
        font-size: 10px;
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
        padding: 10px 14px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ir-stat-row {
        display: grid;
        grid-template-columns: 62px 1fr 34px;
        align-items: center;
        gap: 8px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.08em;
        color: #94A3B8;
      }
      .ir-stat-track {
        height: 6px;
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
        gap: 6px;
      }
      .ir-upgrade-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 10px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(34, 211, 238, 0.20);
      }
      .ir-upgrade-name {
        font-size: 11px;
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
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.08em;
      }
      .ir-upg-btn:disabled {
        opacity: 0.35;
        cursor: default;
        border-color: #475569;
        color: #64748B;
      }
      .ir-mode-toggle {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .ir-seg-btn {
        pointer-events: auto;
        cursor: pointer;
        padding: 9px 10px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(255, 255, 255, 0.18);
        color: #94A3B8;
        font-family: 'Orbitron', sans-serif;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.08em;
        transform: skewX(-4deg);
      }
      .ir-seg-btn[data-active="true"] {
        border-color: #22D3EE;
        background: rgba(34, 211, 238, 0.22);
        color: #FFFFFF;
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
        font-size: 11px;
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
        font-size: 11px;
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
        font-size: 10px;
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
        font-family: 'Orbitron', sans-serif;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-shadow: 0 2px 6px rgba(0, 0, 0, 0.9);
      }
      .ir-score-alpha { color: #22D3EE; }
      .ir-score-bravo { color: #F59E0B; font-size: 11px; }
      .ir-net-tag { color: #94A3B8; font-size: 10px; }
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
        background: #F8FAFC;
        transition: width 450ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .ir-hull-fill {
        position: absolute;
        inset: 0;
        width: 100%;
        background: linear-gradient(90deg, #0891B2 0%, #22D3EE 75%, #A5F3FC 100%);
        transition: width 80ms linear;
      }
      .ir-hull-fill[data-low="true"] {
        background: linear-gradient(90deg, #991B1B 0%, #EF4444 80%, #FCA5A5 100%);
      }
      .ir-cap-shell {
        position: relative;
        height: 7px;
        width: 86%;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid rgba(245, 158, 11, 0.30);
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
        font-size: 11px;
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
        font-size: 9px;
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
        background: conic-gradient(rgba(7, 11, 18, 0.84) var(--cd-deg, 0deg), transparent 0deg);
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

      /* Auto-fading 2-Word Contextual Prompt */
      .ir-ctx-prompt {
        position: fixed;
        bottom: 78px;
        left: 50%;
        transform: translateX(-50%) skewX(-4deg);
        padding: 5px 14px;
        background: rgba(7, 11, 18, 0.84);
        border: 1px solid #F59E0B;
        color: #F8FAFC;
        font-family: 'Orbitron', sans-serif;
        font-size: 13px;
      }
      @media (max-width: 640px) {
        .ir-ctx-prompt {
          bottom: 248px;
          font-size: 11px;
        }
      }
        font-weight: 700;
        letter-spacing: 0.12em;
        opacity: 0;
        transition: opacity 0.18s ease;
        pointer-events: none;
      }

      /* Optional FPS Overlay (OFF by default in player mode) */
      .ir-fps-pill {
        display: none;
        position: fixed;
        top: 10px;
        left: 14px;
        padding: 3px 8px;
        background: rgba(7, 11, 18, 0.78);
        border: 1px solid rgba(34, 211, 238, 0.25);
        font-family: 'Orbitron', sans-serif;
        font-size: 10px;
        font-weight: 700;
        color: #94A3B8;
      }

      /* =====================================================================
         RESPONSIVE 390x844 MOBILE PORTRAIT DUAL-STICK TOUCH OVERLAY
         touch-action: none, >= 48px buttons above 60px bottom safe area
         ===================================================================== */
      .ir-touch-layer {
        display: none;
        position: fixed;
        inset: 0;
        pointer-events: none;
        touch-action: none;
        z-index: 44;
      }
      .ir-touch-layer[data-visible="true"] {
        display: block;
      }
      .ir-stick-zone {
        position: fixed;
        left: 16px;
        bottom: 72px;
        width: 112px;
        height: 112px;
        border-radius: 50%;
        background: rgba(7, 11, 18, 0.56);
        border: 2px solid rgba(34, 211, 238, 0.45);
        pointer-events: auto;
        touch-action: none;
      }
      .ir-stick-knob {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 48px;
        height: 48px;
        margin-left: -24px;
        margin-top: -24px;
        border-radius: 50%;
        background: rgba(34, 211, 238, 0.35);
        border: 2px solid #22D3EE;
        pointer-events: none;
      }
      .ir-touch-actions {
        position: fixed;
        right: 14px;
        bottom: 72px;
        display: grid;
        grid-template-columns: repeat(3, 52px);
        gap: 8px;
        pointer-events: auto;
        touch-action: none;
      }
      .ir-tbtn {
        width: 52px;
        height: 52px;
        min-width: 48px;
        min-height: 48px;
        background: rgba(7, 11, 18, 0.78);
        border: 1px solid rgba(34, 211, 238, 0.45);
        color: #E2F1F8;
        font-family: 'Orbitron', sans-serif;
        font-size: 10px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: auto;
        touch-action: none;
      }
      .ir-tbtn[data-accent="amber"] {
        border-color: #F59E0B;
        color: #F59E0B;
      }
      .ir-tbtn:active, .ir-tbtn[data-down="true"] {
        background: rgba(34, 211, 238, 0.36);
        color: #FFFFFF;
      }

      @media (max-width: 640px) {
        .ir-blade-overlay {
          padding: 16px;
          background: linear-gradient(180deg, rgba(4, 8, 16, 0.88) 0%, rgba(4, 8, 16, 0.72) 60%, rgba(4, 8, 16, 0.28) 100%);
          align-items: flex-start;
          overflow-y: auto;
        }
        .ir-blade-col {
          width: 100%;
          min-width: 0;
        }
        .ir-hydrophone {
          width: 72vw;
          height: 28px;
        }
        .ir-vitals-cluster {
          bottom: 14px;
          left: 12px;
          width: 48vw;
        }
        .ir-skills {
          bottom: 14px;
          right: 12px;
          gap: 5px;
        }
        .ir-skill-slot {
          width: 38px;
          height: 38px;
        }
      }
    `;
    document.head.appendChild(style);
  }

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
        <line x1="0" y1="26" x2="340" y2="26" stroke="rgba(34,211,238,0.28)" stroke-width="1" />
        <g id="ir-hydro-ticks" stroke="rgba(148,163,184,0.45)" stroke-width="1"></g>
        <g id="ir-hydro-blips"></g>
        <polygon points="170,2 166,8 174,8" fill="#F59E0B" />
      </svg>
      <span class="ir-hdg-readout" id="ir-hdg-val">000</span>
    </div>

    <div class="ir-vitals-cluster" id="ir-vitals">
      <div class="ir-score-row">
        <span class="ir-score-alpha" id="ir-score-alpha">ALPHA 0 / 1800</span>
        <span class="ir-score-bravo" id="ir-score-bravo" style="display:none;">BRV 0</span>
        <span class="ir-net-tag" id="ir-net-tag"></span>
      </div>
      <div class="ir-hull-shell">
        <div class="ir-hull-trail" id="ir-hull-trail"></div>
        <div class="ir-hull-fill" id="ir-hull-fill"></div>
      </div>
      <div class="ir-cap-shell">
        <div class="ir-cap-fill" id="ir-cap-fill"></div>
      </div>
    </div>

    <div class="ir-depth-rail" id="ir-depth-rail">
      <div class="ir-depth-track">
        <div class="ir-depth-fill" id="ir-depth-fill"></div>
        <div class="ir-depth-limit" id="ir-depth-limit"></div>
      </div>
      <div class="ir-depth-val" id="ir-depth-val">-016M</div>
    </div>

    <div class="ir-lock-reticle" id="ir-lock-reticle">
      <svg viewBox="0 0 64 64" width="64" height="64" fill="none">
        <polygon id="ir-ret-diamond" points="32,12 52,32 32,52 12,32" stroke="#22D3EE" stroke-width="1.6" stroke-opacity="0.9" />
        <circle cx="32" cy="32" r="2.2" fill="#22D3EE" />
        <circle id="ir-ret-stagger-bg" cx="32" cy="32" r="26" stroke="rgba(255,255,255,0.16)" stroke-width="2.4" stroke-dasharray="102 62" transform="rotate(148 32 32)" />
        <circle id="ir-ret-stagger-arc" cx="32" cy="32" r="26" stroke="#F59E0B" stroke-width="2.6" stroke-dasharray="0 164" stroke-linecap="butt" transform="rotate(148 32 32)" />
      </svg>
    </div>

    <div class="ir-ctx-prompt" id="ir-ctx-prompt"></div>

    <div class="ir-skills" id="ir-skills">
      <div class="ir-skill-slot">
        ${IRONREEF_SVG_ICONS.autocannon}
        <span class="ir-skill-key">LMB</span>
        <div class="ir-skill-cd" id="ir-cd-0"></div>
      </div>
      <div class="ir-skill-slot">
        ${IRONREEF_SVG_ICONS.harpoon}
        <span class="ir-skill-key">RMB</span>
        <div class="ir-skill-cd" id="ir-cd-1"></div>
      </div>
      <div class="ir-skill-slot">
        ${IRONREEF_SVG_ICONS.sonar}
        <span class="ir-skill-key">Q</span>
        <div class="ir-skill-cd" id="ir-cd-2"></div>
      </div>
      <div class="ir-skill-slot">
        ${IRONREEF_SVG_ICONS.torpedo}
        <span class="ir-skill-key">E</span>
        <div class="ir-skill-cd" id="ir-cd-3"></div>
      </div>
    </div>

    <div class="ir-touch-layer" id="ir-touch-layer" data-visible="false">
      <div class="ir-stick-zone" id="ir-stick-zone">
        <div class="ir-stick-knob" id="ir-stick-knob"></div>
      </div>
      <div class="ir-touch-actions" id="ir-touch-actions">
        <button class="ir-tbtn" data-act="up">UP</button>
        <button class="ir-tbtn" data-act="sonar">Q</button>
        <button class="ir-tbtn" data-act="torp">E</button>
        <button class="ir-tbtn" data-act="dn">DN</button>
        <button class="ir-tbtn" data-act="harp" data-accent="amber">HARP</button>
        <button class="ir-tbtn" data-act="fire" data-accent="amber">FIRE</button>
        <button class="ir-tbtn" data-act="boost" style="grid-column: span 3; width:100%; height:48px;">BOOST</button>
      </div>
    </div>
  `;
  root.appendChild(hudEl);

  // Build static hydrophone compass ticks once
  const ticksGroup = hudEl.querySelector('#ir-hydro-ticks');
  let ticksSvg = '';
  for (let x = 14; x <= 326; x += 16) {
    const major = (x - 14) % 64 === 0;
    ticksSvg += `<line x1="${x}" y1="${major ? 14 : 20}" x2="${x}" y2="26" />`;
  }
  ticksGroup.innerHTML = ticksSvg;

  // -------------------------------------------------------------------------
  // 2. Title Left-Blade (Left 33% over Live 3D Underwater Mech Camera)
  // -------------------------------------------------------------------------
  const titleBlade = document.createElement('div');
  titleBlade.id = 'ir-blade-title';
  titleBlade.className = 'ir-blade-overlay';
  titleBlade.innerHTML = `
    <div class="ir-blade-col">
      <div class="ir-kicker">DEEPWATER MECH-BREAKER</div>
      <div class="ir-title">IRONREEF</div>
      <button class="ir-btn" data-primary="true" id="ir-btn-quick"><span>QUICK DIVE</span><span>&gt;</span></button>
      <button class="ir-btn" id="ir-btn-mechbay"><span>MECH BAY</span><span>&gt;</span></button>
      <button class="ir-btn" id="ir-btn-online"><span>ONLINE ROOM</span><span>&gt;</span></button>
      <button class="ir-btn" id="ir-btn-options"><span>OPTIONS</span><span>&gt;</span></button>
    </div>
  `;
  root.appendChild(titleBlade);

  // -------------------------------------------------------------------------
  // 3. MECH BAY Blade (3 Painted 256x256 Portraits + Persistent Salvage Tech)
  // -------------------------------------------------------------------------
  const mechBlade = document.createElement('div');
  mechBlade.id = 'ir-blade-mechbay';
  mechBlade.className = 'ir-blade-overlay';
  mechBlade.style.display = 'none';
  mechBlade.innerHTML = `
    <div class="ir-blade-col">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="ir-kicker">MECH BAY</span>
        <span class="ir-kicker" style="color:#F59E0B;" id="ir-salvage-bank">SALVAGE 450</span>
      </div>
      <div class="ir-subtitle" id="ir-mech-title">PELAGIC-01 BREAKER</div>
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
      <div class="ir-plate ir-stat-panel">
        <div class="ir-plate-inner" style="display:flex;flex-direction:column;gap:5px;">
          <div class="ir-stat-row"><span>HULL</span><div class="ir-stat-track"><div class="ir-stat-fill" id="ir-st-0"></div></div><span id="ir-stv-0">76</span></div>
          <div class="ir-stat-row"><span>THRUST</span><div class="ir-stat-track"><div class="ir-stat-fill" id="ir-st-1"></div></div><span id="ir-stv-1">84</span></div>
          <div class="ir-stat-row"><span>DEPTH</span><div class="ir-stat-track"><div class="ir-stat-fill" id="ir-st-2"></div></div><span id="ir-stv-2">68</span></div>
        </div>
      </div>
      <div class="ir-upgrade-list" id="ir-upgrade-list"></div>
      <button class="ir-btn" data-primary="true" id="ir-bay-dive"><span>DEPLOY DIVE</span><span>&gt;</span></button>
      <button class="ir-btn ir-btn-sm" id="ir-bay-back"><span>BACK</span><span>&lt;</span></button>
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
    <div class="ir-blade-col">
      <div class="ir-kicker">SERVERLESS P2P LINK</div>
      <div class="ir-subtitle">ONLINE ROOM</div>
      <div class="ir-mode-toggle">
        <button class="ir-seg-btn" id="ir-mode-coop" data-active="true">CO-OP PvE</button>
        <button class="ir-seg-btn" id="ir-mode-pvpve" data-active="false">2v2 PvPvE</button>
      </div>
      <button class="ir-btn" data-primary="true" id="ir-host-copy-btn"><span>HOST &amp; COPY</span><span>+</span></button>
      <div class="ir-code-badge" id="ir-room-code-badge" style="display:none;">
        <span id="ir-room-code-text">----</span>
        <span id="ir-room-ping-badge" style="font-size:11px;letter-spacing:0.1em;color:#22D3EE;">HOST</span>
      </div>
      <div class="ir-code-row">
        <input class="ir-code-input" id="ir-join-input" maxlength="4" placeholder="CODE" autocomplete="off" spellcheck="false" />
        <button class="ir-btn ir-btn-sm" id="ir-join-btn" style="justify-content:center;">JOIN</button>
      </div>
      <div class="ir-roster-list" id="ir-roster-list">
        <div class="ir-roster-item"><span style="color:#22D3EE;">ALPHA-1 · LOCAL</span><span style="color:#94A3B8;">READY</span></div>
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
    <div class="ir-blade-col">
      <div class="ir-kicker">SYSTEM TERMINAL</div>
      <div class="ir-subtitle">OPTIONS</div>
      <div class="ir-tab-bar">
        <button class="ir-seg-btn" data-ptab="SYSTEM" data-active="true">SYSTEM</button>
        <button class="ir-seg-btn" data-ptab="CONTROLS" data-active="false">CONTROLS</button>
        <button class="ir-seg-btn" data-ptab="ACCESS" data-active="false">ACCESS</button>
      </div>
      <div id="ir-ptab-system" style="display:flex;flex-direction:column;gap:8px;">
        <button class="ir-btn ir-btn-sm" id="ir-opt-quality"><span>QUALITY: AUTO</span><span>#</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-volume"><span>AUDIO: 85%</span><span>#</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-fps"><span>FPS OVERLAY: OFF</span><span>#</span></button>
      </div>
      <div id="ir-ptab-controls" class="ir-controls-grid" style="display:none;">
        ${CONTROLS_TABLE.map(
          ([act, key]) => `<div class="ir-ctrl-row"><span>${act}</span><span class="ir-ctrl-key">${key}</span></div>`
        ).join('')}
      </div>
      <div id="ir-ptab-access" style="display:none;flex-direction:column;gap:8px;">
        <button class="ir-btn ir-btn-sm" id="ir-opt-hivis"><span>HIGH-VISIBILITY: OFF</span><span>#</span></button>
        <button class="ir-btn ir-btn-sm" id="ir-opt-touch"><span>TOUCH PAD: AUTO</span><span>#</span></button>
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
    <div class="ir-blade-col">
      <div class="ir-kicker" id="ir-res-kicker">EXTRACTION COMPLETE</div>
      <div class="ir-title" id="ir-res-title" style="font-size:38px;">VICTORY</div>
      <div class="ir-plate ir-stat-panel">
        <div class="ir-plate-inner" style="display:flex;flex-direction:column;gap:6px;">
          <div class="ir-ctrl-row"><span>SALVAGE BANKED</span><span class="ir-ctrl-key" id="ir-res-salvage">+0</span></div>
          <div class="ir-ctrl-row"><span>MAX DEPTH</span><span class="ir-ctrl-key" id="ir-res-depth">0M</span></div>
          <div class="ir-ctrl-row"><span>BREACH RIPS</span><span class="ir-ctrl-key" id="ir-res-rips">0</span></div>
        </div>
      </div>
      <button class="ir-btn" data-primary="true" id="ir-res-again"><span>DIVE AGAIN</span><span>&gt;</span></button>
      <button class="ir-btn ir-btn-sm" id="ir-res-bay"><span>MECH BAY</span><span>&gt;</span></button>
    </div>
  `;
  root.appendChild(resultBlade);

  document.body.appendChild(root);

  // -------------------------------------------------------------------------
  // Internal State Updaters
  // -------------------------------------------------------------------------

  const updateTouchVisibility = () => {
    const touchEl = hudEl.querySelector('#ir-touch-layer');
    if (!touchEl) return;
    const isPlaying = screen === 'PLAYING';
    let show = false;
    if (isPlaying) {
      if (profile.touchMode === 'on') show = true;
      else if (profile.touchMode === 'auto') {
        const coarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        const narrow = typeof window !== 'undefined' && window.innerWidth <= 640;
        show = !!(coarse || narrow);
      }
    }
    touchEl.dataset.visible = String(show);
  };

  const renderMechBay = () => {
    const chosen = MECH_ROSTER_LIST.find((m) => m.id === profile.selectedFrameId) || MECH_ROSTER_LIST[0];
    mechBlade.querySelector('#ir-mech-title').textContent = `${chosen.codeName} ${chosen.displayName}`;
    mechBlade.querySelector('#ir-salvage-bank').textContent = `SALVAGE ${profile.salvageBank}`;
    mechBlade.querySelectorAll('.ir-mech-card').forEach((card) => {
      card.dataset.active = String(card.dataset.frame === chosen.id);
    });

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
  };

  const renderPauseOptions = () => {
    pauseBlade.querySelector('#ir-opt-quality span').textContent = `QUALITY: ${profile.quality.toUpperCase()}`;
    pauseBlade.querySelector('#ir-opt-volume span').textContent = `AUDIO: ${Math.round(profile.volume * 100)}%`;
    pauseBlade.querySelector('#ir-opt-fps span').textContent = `FPS OVERLAY: ${showFps ? 'ON' : 'OFF'}`;
    pauseBlade.querySelector('#ir-opt-hivis span').textContent = `HIGH-VISIBILITY: ${profile.highVisibility ? 'ON' : 'OFF'}`;
    pauseBlade.querySelector('#ir-opt-touch span').textContent = `TOUCH PAD: ${profile.touchMode.toUpperCase()}`;
    hudEl.querySelector('#ir-fps-pill').style.display = showFps ? 'block' : 'none';
  };

  const setPauseTab = (tabName) => {
    pauseTab = tabName;
    pauseBlade.querySelectorAll('[data-ptab]').forEach((b) => {
      b.dataset.active = String(b.dataset.ptab === tabName);
    });
    pauseBlade.querySelector('#ir-ptab-system').style.display = tabName === 'SYSTEM' ? 'flex' : 'none';
    pauseBlade.querySelector('#ir-ptab-controls').style.display = tabName === 'CONTROLS' ? 'flex' : 'none';
    pauseBlade.querySelector('#ir-ptab-access').style.display = tabName === 'ACCESS' ? 'flex' : 'none';
  };

  const setScreen = (rawNext) => {
    let next = String(rawNext || 'TITLE').toUpperCase();
    if (next === 'PAUSE') next = 'PAUSED';
    const isComposite = next === 'LOOKDEV_COMPOSITE';
    if (screen !== next && next === 'PAUSED') previousScreen = screen;
    screen = next;
    titleBlade.style.display = next === 'TITLE' || isComposite ? 'flex' : 'none';
    mechBlade.style.display = next === 'MECH_BAY' ? 'flex' : 'none';
    onlineBlade.style.display = next === 'ONLINE' ? 'flex' : 'none';
    pauseBlade.style.display = next === 'PAUSED' ? 'flex' : 'none';
    resultBlade.style.display = next === 'RESULT' ? 'flex' : 'none';
    hudEl.style.display = next === 'PLAYING' || next === 'PAUSED' || isComposite ? 'block' : 'none';
    if (next === 'MECH_BAY') renderMechBay();
    if (next === 'PAUSED') renderPauseOptions();
    updateTouchVisibility();
    onPauseChange(next === 'PAUSED');
  };

  const flashContextualPrompt = (label, durationMs = 1900) => {
    const el = hudEl.querySelector('#ir-ctx-prompt');
    if (!el) return;
    // Enforce concise 2-3 word tactical prompt (zero prose, zero emojis)
    const clean = stripNonAsciiEmoji(label).toUpperCase().split(/\s+/).slice(0, 3).join(' ');
    if (!clean) return;
    el.textContent = clean;
    el.style.opacity = '1';
    if (promptTimer) clearTimeout(promptTimer);
    promptTimer = setTimeout(() => {
      el.style.opacity = '0';
    }, durationMs);
  };

  const launchDive = (mode = selectedMode, roomCode = activeRoomCode) => {
    onUiSound('confirm');
    setScreen('PLAYING');
    onStartDive({
      mode,
      roomCode,
      frameId: profile.selectedFrameId,
      upgrades: { ...profile.upgrades },
    });
  };

  // -------------------------------------------------------------------------
  // Event Wiring
  // -------------------------------------------------------------------------

  root.querySelectorAll('button, .ir-mech-card').forEach((el) => {
    el.addEventListener('mouseenter', () => onUiSound('hover'));
  });

  // Title Blade
  titleBlade.querySelector('#ir-btn-quick').addEventListener('click', () => {
    selectedMode = 'coop_pve';
    activeRoomCode = '';
    launchDive('coop_pve', '');
  });
  titleBlade.querySelector('#ir-btn-mechbay').addEventListener('click', () => {
    onUiSound('confirm');
    setScreen('MECH_BAY');
  });
  titleBlade.querySelector('#ir-btn-online').addEventListener('click', () => {
    onUiSound('confirm');
    setScreen('ONLINE');
  });
  titleBlade.querySelector('#ir-btn-options').addEventListener('click', () => {
    onUiSound('confirm');
    setScreen('PAUSED');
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
  mechBlade.querySelector('#ir-bay-back').addEventListener('click', () => {
    onUiSound('back');
    setScreen('TITLE');
  });

  // Online Room Blade
  const setModeUi = (modeId) => {
    selectedMode = MATCH_MODES[modeId] ? modeId : 'coop_pve';
    onlineBlade.querySelector('#ir-mode-coop').dataset.active = String(selectedMode === 'coop_pve');
    onlineBlade.querySelector('#ir-mode-pvpve').dataset.active = String(selectedMode === 'pvpve_2v2');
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

  onlineBlade.querySelector('#ir-host-copy-btn').addEventListener('click', async () => {
    onUiSound('confirm');
    const res = await onHostRoom({ mode: selectedMode, frameId: profile.selectedFrameId });
    const code = typeof res === 'string' ? res : res?.roomCode || '';
    if (code) {
      activeRoomCode = code;
      isRoomHost = true;
      const badge = onlineBlade.querySelector('#ir-room-code-badge');
      badge.style.display = 'flex';
      onlineBlade.querySelector('#ir-room-code-text').textContent = code;
      onlineBlade.querySelector('#ir-room-ping-badge').textContent = 'COPIED';
      onlineBlade.querySelector('#ir-online-launch').style.display = 'flex';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).catch(() => {});
      }
    }
  });

  const joinInput = onlineBlade.querySelector('#ir-join-input');
  joinInput.addEventListener('input', () => {
    joinInput.value = joinInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  });

  onlineBlade.querySelector('#ir-join-btn').addEventListener('click', async () => {
    const code = joinInput.value.trim().toUpperCase();
    if (code.length !== 4) return;
    onUiSound('confirm');
    const badge = onlineBlade.querySelector('#ir-room-code-badge');
    badge.style.display = 'flex';
    onlineBlade.querySelector('#ir-room-code-text').textContent = code;
    onlineBlade.querySelector('#ir-room-ping-badge').textContent = 'LINKING';
    const res = await onJoinRoom(code, { frameId: profile.selectedFrameId });
    if (res && res.ok !== false) {
      activeRoomCode = code;
      isRoomHost = false;
      if (res.mode) setModeUi(res.mode);
      onlineBlade.querySelector('#ir-room-ping-badge').textContent = 'LINKED';
      launchDive(res.mode || selectedMode, code);
    } else {
      onlineBlade.querySelector('#ir-room-ping-badge').textContent = 'NO HOST';
    }
  });

  onlineBlade.querySelector('#ir-online-launch').addEventListener('click', () => {
    launchDive(selectedMode, activeRoomCode);
  });

  onlineBlade.querySelector('#ir-online-back').addEventListener('click', () => {
    onUiSound('back');
    if (activeRoomCode) {
      activeRoomCode = '';
      isRoomHost = false;
      onLeaveRoom();
    }
    setScreen('TITLE');
  });

  // Pause / Options / Accessibility Blade
  pauseBlade.querySelectorAll('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onUiSound('confirm');
      setPauseTab(btn.dataset.ptab);
    });
  });

  const qualityCycle = ['auto', 'ultra', 'high', 'balanced'];
  pauseBlade.querySelector('#ir-opt-quality').addEventListener('click', () => {
    onUiSound('confirm');
    const idx = (qualityCycle.indexOf(profile.quality) + 1) % qualityCycle.length;
    profile.quality = qualityCycle[idx];
    saveIronreefProfile(profile);
    renderPauseOptions();
    onQualityChange(profile.quality);
  });

  const volCycle = [0.85, 1.0, 0.5, 0.0];
  pauseBlade.querySelector('#ir-opt-volume').addEventListener('click', () => {
    onUiSound('confirm');
    const idx = volCycle.findIndex((v) => Math.abs(v - profile.volume) < 0.05);
    profile.volume = volCycle[(idx + 1) % volCycle.length];
    saveIronreefProfile(profile);
    renderPauseOptions();
    onVolumeChange(profile.volume);
  });

  pauseBlade.querySelector('#ir-opt-fps').addEventListener('click', () => {
    onUiSound('confirm');
    showFps = !showFps;
    renderPauseOptions();
    onFpsToggle(showFps);
  });

  pauseBlade.querySelector('#ir-opt-hivis').addEventListener('click', () => {
    onUiSound('confirm');
    profile.highVisibility = !profile.highVisibility;
    saveIronreefProfile(profile);
    renderPauseOptions();
    onHighVisibilityChange(profile.highVisibility);
  });

  const touchCycle = ['auto', 'on', 'off'];
  pauseBlade.querySelector('#ir-opt-touch').addEventListener('click', () => {
    onUiSound('confirm');
    const idx = (touchCycle.indexOf(profile.touchMode) + 1) % touchCycle.length;
    profile.touchMode = touchCycle[idx];
    saveIronreefProfile(profile);
    renderPauseOptions();
    updateTouchVisibility();
  });

  pauseBlade.querySelector('#ir-pause-resume').addEventListener('click', () => {
    onUiSound('confirm');
    setScreen(previousScreen === 'PLAYING' ? 'PLAYING' : 'TITLE');
  });

  pauseBlade.querySelector('#ir-pause-title').addEventListener('click', () => {
    onUiSound('back');
    setScreen('TITLE');
    onReturnToTitle();
  });

  // Result Blade
  resultBlade.querySelector('#ir-res-again').addEventListener('click', () => launchDive(selectedMode, activeRoomCode));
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
        onUiSound('confirm');
        setScreen(previousScreen === 'PLAYING' ? 'PLAYING' : 'TITLE');
      } else if (screen === 'MECH_BAY' || screen === 'ONLINE') {
        onUiSound('back');
        setScreen('TITLE');
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', updateTouchVisibility);

  // -------------------------------------------------------------------------
  // Mobile Dual-Stick Touch Input Handlers (touch-action: none)
  // -------------------------------------------------------------------------
  const stickZone = hudEl.querySelector('#ir-stick-zone');
  const stickKnob = hudEl.querySelector('#ir-stick-knob');
  let stickPointerId = null;
  let stickCenter = { x: 0, y: 0 };

  stickZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stickPointerId = e.pointerId;
    const rect = stickZone.getBoundingClientRect();
    stickCenter = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
    if (stickZone.setPointerCapture) stickZone.setPointerCapture(e.pointerId);
  });
  stickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPointerId) return;
    e.preventDefault();
    const maxR = 38;
    const dx = e.clientX - stickCenter.x;
    const dy = e.clientY - stickCenter.y;
    const dist = Math.hypot(dx, dy) || 1;
    const clamped = Math.min(dist, maxR);
    const nx = (dx / dist) * (clamped / maxR);
    const ny = (dy / dist) * (clamped / maxR);
    stickKnob.style.transform = `translate(${nx * maxR}px, ${ny * maxR}px)`;
    touchState.strafe = nx;
    touchState.surge = -ny;
  });
  const resetStick = (e) => {
    if (e.pointerId !== stickPointerId) return;
    stickPointerId = null;
    stickKnob.style.transform = 'translate(0px, 0px)';
    touchState.strafe = 0;
    touchState.surge = 0;
  };
  stickZone.addEventListener('pointerup', resetStick);
  stickZone.addEventListener('pointercancel', resetStick);

  hudEl.querySelectorAll('.ir-tbtn').forEach((btn) => {
    const act = btn.dataset.act;
    const setAct = (down) => {
      btn.dataset.down = String(down);
      if (act === 'fire') touchState.firePrimary = down;
      else if (act === 'harp') touchState.fireHarpoon = down;
      else if (act === 'sonar') touchState.fireSonar = down;
      else if (act === 'torp') touchState.fireTorpedo = down;
      else if (act === 'boost') touchState.boost = down;
      else if (act === 'up') touchState.heave = down ? 1 : 0;
      else if (act === 'dn') touchState.heave = down ? -1 : 0;
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      setAct(true);
    });
    btn.addEventListener('pointerup', (e) => {
      e.preventDefault();
      setAct(false);
    });
    btn.addEventListener('pointercancel', () => setAct(false));
    btn.addEventListener('pointerleave', () => setAct(false));
  });

  renderMechBay();
  renderPauseOptions();

  // -------------------------------------------------------------------------
  // Public API for src/main.mjs
  // -------------------------------------------------------------------------
  return {
    baseKit,
    getProfile: () => ({ ...profile, upgrades: { ...profile.upgrades } }),
    getScreen: () => screen,
    setScreen,
    flashContextualPrompt,
    getTouchControlState: () => ({ ...touchState }),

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
      renderMechBay();
      return profile.salvageBank;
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
            return `<div class="ir-roster-item"><span style="color:${teamCol};">${stripNonAsciiEmoji(r.name).slice(0, 14)}</span><span style="color:#94A3B8;">${tag}</span></div>`;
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
        const pingBadge = onlineBlade.querySelector('#ir-room-ping-badge');
        if (pingBadge && status.roomCode) {
          pingBadge.textContent =
            status.role === 'host'
              ? `${status.peerCount}/4`
              : status.pingMs > 0
                ? `${status.pingMs}MS`
                : 'LINKED';
        }
      }
    },

    /**
     * Per-frame Gameplay HUD update from deterministic match state + projected lock reticle.
     */
    updateHud({
      player,
      state,
      lockScreenPos = null, // { visible, x, y, resonancePct, staggered }
      bearingBlips = [], // Array<{ relAngleRad, kind: 'alpha'|'bravo'|'boss'|'salvage'|'enemy', alpha }>
      fps = 60,
    } = {}) {
      if (!player || !state) return;

      // 1. Hull Bar + 450ms white delayed lag-damage trail + Capacitor Bar
      const hpPct = Math.max(0, Math.min(100, (player.hp / Math.max(player.maxHp, 1)) * 100));
      const hullFill = hudEl.querySelector('#ir-hull-fill');
      const hullTrail = hudEl.querySelector('#ir-hull-trail');
      hullFill.style.width = `${hpPct.toFixed(1)}%`;
      hullFill.dataset.low = String(hpPct < 28);
      if (hpPct < lastHpPct) {
        if (trailTimer) clearTimeout(trailTimer);
        trailTimer = setTimeout(() => {
          hullTrail.style.width = `${hpPct.toFixed(1)}%`;
        }, 120);
      } else {
        hullTrail.style.width = `${hpPct.toFixed(1)}%`;
      }
      lastHpPct = hpPct;

      const spec = MECH_FRAMES[player.frameId] || MECH_FRAMES.breaker;
      const capPct = Math.max(0, Math.min(100, (player.capacitor / Math.max(spec.maxCapacitor, 1)) * 100));
      hudEl.querySelector('#ir-cap-fill').style.width = `${capPct.toFixed(1)}%`;

      // 2. Compact Salvage Score
      const alphaEl = hudEl.querySelector('#ir-score-alpha');
      const bravoEl = hudEl.querySelector('#ir-score-bravo');
      alphaEl.textContent = `ALPHA ${Math.round(state.teamScores?.alpha || 0)} / ${state.targetSalvage || 1800}`;
      if (state.mode === 'pvpve_2v2') {
        bravoEl.style.display = 'inline';
        bravoEl.textContent = `BRV ${Math.round(state.teamScores?.bravo || 0)}`;
      } else {
        bravoEl.style.display = 'none';
      }

      // 3. Right-edge Depth / Crush Pressure Altimeter
      const ratedDepth = spec.ratedDepthM + (player.upgrades?.pressure_hull || 0) * 95;
      const depthM = Math.max(0, Math.round(player.depthM || Math.max(0, -(player.pos?.[1] || 0))));
      const maxScale = Math.max(600, ratedDepth * 1.25);
      const depthPct = Math.max(2, Math.min(100, (depthM / maxScale) * 100));
      const limitPct = Math.max(10, Math.min(95, (ratedDepth / maxScale) * 100));
      const depthFill = hudEl.querySelector('#ir-depth-fill');
      const depthVal = hudEl.querySelector('#ir-depth-val');
      hudEl.querySelector('#ir-depth-limit').style.top = `${limitPct.toFixed(1)}%`;
      depthFill.style.height = `${depthPct.toFixed(1)}%`;

      let depthState = 'safe';
      if (player.crushStress > 0.02 || depthM > ratedDepth) depthState = 'crush';
      else if (depthM >= ratedDepth * 0.82) depthState = 'warn';
      depthVal.dataset.state = depthState;
      depthFill.style.background =
        depthState === 'crush' ? '#EF4444' : depthState === 'warn' ? '#F59E0B' : '#22D3EE';
      depthVal.textContent = `-${String(depthM).padStart(3, '0')}M`;

      // 4. Top-edge 180-deg Hydrophone Bearing Strip
      const deg = ((Math.round((-(player.yaw || 0) * 180) / Math.PI) % 360) + 360) % 360;
      hudEl.querySelector('#ir-hdg-val').textContent = String(deg).padStart(3, '0');
      const blipsGroup = hudEl.querySelector('#ir-hydro-blips');
      let blipsSvg = '';
      const halfPi = Math.PI * 0.5;
      for (let i = 0; i < bearingBlips.length; i++) {
        const b = bearingBlips[i];
        if (Math.abs(b.relAngleRad) > halfPi) continue;
        const bx = 170 + (b.relAngleRad / halfPi) * 154;
        const op = Math.max(0.25, Math.min(1, b.alpha ?? 1)).toFixed(2);
        if (b.kind === 'alpha') {
          // Cyan Chevron (Alpha ally)
          blipsSvg += `<polyline points="${bx - 5},16 ${bx},10 ${bx + 5},16" fill="none" stroke="#22D3EE" stroke-width="2" opacity="${op}" />`;
        } else if (b.kind === 'bravo') {
          // Amber Diamond (Bravo rival)
          blipsSvg += `<polygon points="${bx},8 ${bx + 5},14 ${bx},20 ${bx - 5},14" fill="#F59E0B" opacity="${op}" />`;
        } else if (b.kind === 'boss') {
          // Crimson Ring (Leviathan)
          blipsSvg += `<circle cx="${bx}" cy="14" r="5.5" fill="none" stroke="#EF4444" stroke-width="2.2" opacity="${op}" />`;
        } else if (b.kind === 'salvage') {
          // Teal Square (Salvage Vault)
          blipsSvg += `<rect x="${bx - 4}" y="10" width="8" height="8" fill="#14B8A6" opacity="${op}" />`;
        } else {
          // Coral Triangle (Hostile construct)
          blipsSvg += `<polygon points="${bx},9 ${bx + 4.5},18 ${bx - 4.5},18" fill="#FB7185" opacity="${op}" />`;
        }
      }
      blipsGroup.innerHTML = blipsSvg;

      // 5. Bottom-right 4 Skill Icons Radial Conic Cooldowns
      const cds = [
        [player.primaryCooldown || 0, spec.primary.cooldownSec],
        [player.harpoonCooldown || 0, spec.harpoon.cooldownSec],
        [player.sonarCooldown || 0, spec.sonar.cooldownSec],
        [player.torpedoCooldown || 0, spec.torpedo.cooldownSec],
      ];
      for (let i = 0; i < 4; i++) {
        const [rem, maxCd] = cds[i];
        const el = hudEl.querySelector(`#ir-cd-${i}`);
        if (!el) continue;
        if (rem > 0.08 && maxCd > 0.25) {
          const frac = Math.max(0, Math.min(1, rem / maxCd));
          el.style.display = 'flex';
          el.style.setProperty('--cd-deg', `${Math.round(frac * 360)}deg`);
          el.textContent = rem >= 1 ? String(Math.ceil(rem)) : rem.toFixed(1);
        } else {
          el.style.display = 'none';
        }
      }

      // 6. Central Thin-Line SVG Lock-On Diamond + Curved Hull Resonance Stagger Arc
      const ret = hudEl.querySelector('#ir-lock-reticle');
      if (lockScreenPos && lockScreenPos.visible) {
        ret.style.opacity = '1';
        ret.style.left = `${Math.round(lockScreenPos.x)}px`;
        ret.style.top = `${Math.round(lockScreenPos.y)}px`;
        const arc = hudEl.querySelector('#ir-ret-stagger-arc');
        const diamond = hudEl.querySelector('#ir-ret-diamond');
        const pct = Math.max(0, Math.min(1, lockScreenPos.resonancePct || 0));
        const arcLen = Math.round(pct * 102);
        arc.setAttribute('stroke-dasharray', `${arcLen} 164`);
        if (lockScreenPos.staggered) {
          arc.setAttribute('stroke', '#EF4444');
          diamond.setAttribute('stroke', '#EF4444');
        } else {
          arc.setAttribute('stroke', '#F59E0B');
          diamond.setAttribute('stroke', '#22D3EE');
        }
      } else {
        ret.style.opacity = '0';
      }

      // 7. Optional FPS Overlay
      if (showFps) {
        hudEl.querySelector('#ir-fps-pill').textContent = `${Math.round(fps)} FPS`;
      }
    },

    showMatchResult({ victory = true, salvageEarned = 0, maxDepthM = 0, breachRips = 0 } = {}) {
      this.bankSalvage(salvageEarned);
      resultBlade.querySelector('#ir-res-kicker').textContent = victory ? 'EXTRACTION COMPLETE' : 'HULL BREACH';
      resultBlade.querySelector('#ir-res-title').textContent = victory ? 'VICTORY' : 'DEFEAT';
      resultBlade.querySelector('#ir-res-salvage').textContent = `+${Math.round(salvageEarned)}`;
      resultBlade.querySelector('#ir-res-depth').textContent = `${Math.round(maxDepthM)}M`;
      resultBlade.querySelector('#ir-res-rips').textContent = String(Math.round(breachRips));
      setScreen('RESULT');
    },

    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updateTouchVisibility);
      if (promptTimer) clearTimeout(promptTimer);
      if (trailTimer) clearTimeout(trailTimer);
      root.remove();
    },
  };
}
