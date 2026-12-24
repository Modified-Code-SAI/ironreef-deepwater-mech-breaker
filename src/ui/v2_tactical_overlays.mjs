// Ironreef v2.0 Zero-Emoji Tactical SVG HUD Overlays (<=18% coverage, <=28 HUD words):
// Diegetic Parry/Overdrive/Mag-Lock reticle rings, Field Augment 3-card draft strip,
// 4-way Quick-Ping radial wheel, non-blocking Radio caption strip, Colorblind presets & HUD Scale.

export const QUICK_PING_TYPES = Object.freeze(['attack', 'relic', 'regroup', 'extract']);

export const QUICK_PING_META = Object.freeze({
  attack: Object.freeze({ id: 'attack', label: 'ATTACK', pos: 'n', color: '#F43F5E', shape: 'triangle' }),
  relic: Object.freeze({ id: 'relic', label: 'RELIC', pos: 'e', color: '#F59E0B', shape: 'diamond' }),
  regroup: Object.freeze({ id: 'regroup', label: 'REGROUP', pos: 's', color: '#22D3EE', shape: 'chevron' }),
  extract: Object.freeze({ id: 'extract', label: 'EXTRACT', pos: 'w', color: '#14B8A6', shape: 'beacon' }),
});

export const COLORBLIND_PRESETS = Object.freeze({
  default: Object.freeze({ id: 'default', label: 'OFF', primary: '#22D3EE', accent: '#F59E0B', danger: '#EF4444', safe: '#14B8A6', relic: '#F43F5E' }),
  deuteranopia: Object.freeze({ id: 'deuteranopia', label: 'DEUT', primary: '#56B4E9', accent: '#E69F00', danger: '#D55E00', safe: '#0072B2', relic: '#CC79A7' }),
  protanopia: Object.freeze({ id: 'protanopia', label: 'PROT', primary: '#56B4E9', accent: '#F0E442', danger: '#E69F00', safe: '#0072B2', relic: '#CC79A7' }),
  tritanopia: Object.freeze({ id: 'tritanopia', label: 'TRIT', primary: '#009E73', accent: '#E69F00', danger: '#D55E00', safe: '#56B4E9', relic: '#CC79A7' }),
});

export const VALID_COLORBLIND_MODES = Object.freeze(Object.keys(COLORBLIND_PRESETS));
export const VALID_HUD_SCALES = Object.freeze([0.85, 1.0, 1.15]);

const EMOJI_RE = /\p{Extended_Pictographic}/gu;
export const sanitizeNoEmoji = (s) => String(s || '').replace(EMOJI_RE, '').replace(/\s+/g, ' ').trim();
export const countHudWords = (s) => { const c = sanitizeNoEmoji(s); return c ? c.split(/\s+/).filter(Boolean).length : 0; };

const AUGMENT_SHORT_CHIPS = Object.freeze({
  cryo_cavitation: '+14% DMG / +18% STG', hydro_capacitor_coil: '+22% CAP / +15 MAX',
  thermocline_stabilizers: '+15% THR / 35% RES', mag_anchor_braces: '+2.5M LOCK / +25% ROF',
  biolum_tracking: '+35M LOCK / +2.5S TAG', overcharged_parry: '+40% PARRY / +18 OVR',
  slingshot_mine_whip: '+45% SLAM / 22M AOE', relic_siphon_winch: '+20% PAY / +30% VLT',
  brine_coated_plating: '-50% HAZ / +120M DEP', abyssal_overdrive_core: '+35% OVR / +2.5S DUR',
  twin_harpoon_capacitor: '-30% HRP / +95 HEAL', hadal_resonance_lance: '+22% DMG / +20% PRC',
  pressure_vent_cells: '+12% CAP / -20% HAZ', ballast_trim_fins: '+10% THR / +1.5M LOCK',
  sonar_echo_baffles: '+25M LOCK / +12% STG', reinforced_bulkhead: '+90M DEP / +18% VLT',
  curse_conduit_coil: '+10% DMG / +18% PAY', vortex_dampener_rig: '40% RES / +18% ROF',
  tether_breaker_spools: '-20% HRP / +30% SLAM', aegis_pulse_matrix: '+25% PARRY / +15% OVR',
  leviathan_bane_core: '+18% DMG / +22% STG', pelagic_overclock_bus: '+25 MAX / +2.0S OVR',
  hadal_breach_reactor: '+120 HEAL / +25% PRC', singularity_prism_lens: '+45M LOCK / +22 OVR',
});

const RARITY_STYLE = Object.freeze({
  common: { color: '#38BDF8', shape: 'circle', svg: '<circle cx="6" cy="6" r="4" stroke="currentColor" stroke-width="1.6" fill="none"/>' },
  abyssal: { color: '#F59E0B', shape: 'diamond', svg: '<polygon points="6,1 11,6 6,11 1,6" stroke="currentColor" stroke-width="1.6" fill="none"/>' },
  relic: { color: '#F43F5E', shape: 'hexagon', svg: '<polygon points="6,1 10.5,3.5 10.5,8.5 6,11 1.5,8.5 1.5,3.5" stroke="currentColor" stroke-width="1.6" fill="none"/>' },
});

const PING_SVGS = Object.freeze({
  attack: '<svg viewBox="0 0 18 18" width="15" height="15" fill="none"><polygon points="9,2 16,15 2,15" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="11" r="1.4" fill="currentColor"/></svg>',
  relic: '<svg viewBox="0 0 18 18" width="15" height="15" fill="none"><polygon points="9,2 16,9 9,16 2,9" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="9" r="1.8" fill="currentColor"/></svg>',
  regroup: '<svg viewBox="0 0 18 18" width="15" height="15" fill="none"><polyline points="3,11 9,5 15,11" stroke="currentColor" stroke-width="1.8"/><polyline points="5,15 9,11 13,15" stroke="currentColor" stroke-width="1.6"/></svg>',
  extract: '<svg viewBox="0 0 18 18" width="15" height="15" fill="none"><line x1="9" y1="15" x2="9" y2="4" stroke="currentColor" stroke-width="1.8"/><polyline points="5,8 9,3 13,8" stroke="currentColor" stroke-width="1.8"/><line x1="4" y1="15" x2="14" y2="15" stroke="currentColor" stroke-width="1.6"/></svg>',
});

const TONE_SVGS = Object.freeze({
  pelagic: '<svg viewBox="0 0 14 14" width="12" height="12" fill="none"><polygon points="7,1 13,12 1,12" stroke="currentColor" stroke-width="1.6"/></svg>',
  hadal: '<svg viewBox="0 0 14 14" width="12" height="12" fill="none"><polygon points="7,1 13,7 7,13 1,7" stroke="currentColor" stroke-width="1.6"/></svg>',
  alert: '<svg viewBox="0 0 14 14" width="12" height="12" fill="none"><polygon points="4,1 10,1 13,4 13,10 10,13 4,13 1,10 1,4" stroke="currentColor" stroke-width="1.6"/></svg>',
});

export function formatAugmentCard(aug, index = 0) {
  const rarity = RARITY_STYLE[aug?.rarity] ? aug.rarity : 'common';
  const rMeta = RARITY_STYLE[rarity];
  const title = sanitizeNoEmoji(aug?.name || aug?.id || 'AUGMENT').toUpperCase().split(/\s+/).slice(0, 3).join(' ');
  const statChip = sanitizeNoEmoji(AUGMENT_SHORT_CHIPS[aug?.id] || aug?.summary || '').split(/\s+/).slice(0, 5).join(' ').toUpperCase();
  const completesSynergy = Boolean(aug?.completesSynergy);
  return { index, id: aug?.id || `aug_${index}`, keyLabel: `[${index + 1}]`, title, statChip, completesSynergy, rarity, color: rMeta.color, shape: rMeta.shape, iconSvg: `<svg viewBox="0 0 12 12" width="11" height="11" fill="none">${rMeta.svg}</svg>` };
}

export function applyColorblindPreset(rootEl, mode = 'default') {
  const preset = COLORBLIND_PRESETS[mode] || COLORBLIND_PRESETS.default;
  if (!rootEl || !rootEl.style) return preset;
  rootEl.dataset.cbMode = preset.id;
  rootEl.style.setProperty('--ir-primary', preset.primary);
  rootEl.style.setProperty('--ir-accent', preset.accent);
  rootEl.style.setProperty('--ir-danger', preset.danger);
  rootEl.style.setProperty('--ir-safe', preset.safe);
  rootEl.style.setProperty('--ir-relic', preset.relic);
  return preset;
}

export function applyHudScale(hudEl, scale = 1.0) {
  const clamped = Math.max(0.85, Math.min(1.15, Number(scale) || 1.0));
  if (hudEl && hudEl.style) hudEl.style.setProperty('--ir-hud-scale', clamped.toFixed(2));
  return clamped;
}

const OVERLAY_CSS = `
.ir-ui-root { --ir-primary: #22D3EE; --ir-accent: #F59E0B; --ir-danger: #EF4444; --ir-safe: #14B8A6; --ir-relic: #F43F5E; }
.ir-ui-root[data-cb-mode="deuteranopia"] .ir-hull-fill, .ir-ui-root[data-cb-mode="protanopia"] .ir-hull-fill, .ir-ui-root[data-cb-mode="tritanopia"] .ir-hull-fill { background: linear-gradient(90deg, var(--ir-safe), var(--ir-primary)); }
.ir-ui-root[data-cb-mode="deuteranopia"] .ir-hull-fill[data-low="true"], .ir-ui-root[data-cb-mode="protanopia"] .ir-hull-fill[data-low="true"], .ir-ui-root[data-cb-mode="tritanopia"] .ir-hull-fill[data-low="true"] { background: var(--ir-danger); }
.ir-ui-root[data-cb-mode="deuteranopia"] .ir-cap-fill, .ir-ui-root[data-cb-mode="protanopia"] .ir-cap-fill, .ir-ui-root[data-cb-mode="tritanopia"] .ir-cap-fill { background: var(--ir-accent); }
.ir-hud { --ir-hud-scale: 1; }
.ir-hud .ir-vitals-cluster { transform-origin: bottom left; transform: skewX(-4deg) scale(var(--ir-hud-scale, 1)); }
.ir-hud .ir-skills { transform-origin: bottom right; transform: scale(var(--ir-hud-scale, 1)); }
.ir-hud .ir-depth-rail { transform-origin: right center; transform: translateY(-50%) scale(var(--ir-hud-scale, 1)); }
.ir-v2-reticle { position: fixed; left: 50%; top: 50%; width: 76px; height: 76px; transform: translate(-50%, -50%); pointer-events: none; background: transparent; display: none; }
.ir-v2-augment-bar { display: none; position: fixed; bottom: 52px; left: 50%; transform: translateX(-50%); width: min(444px, 88vw); flex-direction: column; gap: 4px; pointer-events: auto; z-index: 46; }
.ir-v2-aug-cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.ir-v2-aug-card { cursor: pointer; padding: 6px 7px; background: rgba(7,11,18,0.88); border: 1px solid rgba(34,211,238,0.32); border-top: 3px solid var(--card-col,#38BDF8); color: #E2F1F8; font-family: 'Orbitron',sans-serif; text-align: left; clip-path: polygon(0% 0%, calc(100% - 8px) 0%, 100% 8px, 100% 100%, 8px 100%, 0% calc(100% - 8px)); display: flex; flex-direction: column; gap: 2px; }
.ir-v2-aug-card:hover, .ir-v2-aug-card[data-sel="true"] { border-color: var(--card-col,#22D3EE); background: rgba(15,28,44,0.94); }
.ir-v2-aug-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 700; color: var(--card-col,#38BDF8); }
.ir-v2-aug-title { font-size: 12px; font-weight: 700; color: #F8FAFC; line-height: 1.15; }
.ir-v2-aug-chip { font-family: 'Chakra Petch',sans-serif; font-size: 12px; font-weight: 700; color: #94A3B8; }
.ir-v2-aug-timer { height: 2px; width: 100%; background: rgba(255,255,255,0.12); overflow: hidden; }
.ir-v2-aug-timer-fill { height: 100%; width: 100%; background: var(--ir-accent,#F59E0B); transition: width 90ms linear; }
.ir-v2-ping-wheel { display: none; position: fixed; left: 50%; top: 50%; width: 184px; height: 184px; transform: translate(-50%,-50%); pointer-events: auto; z-index: 48; }
.ir-v2-ping-btn { position: absolute; cursor: pointer; width: 76px; height: 34px; background: rgba(7,11,18,0.90); border: 1px solid var(--ping-col,#22D3EE); color: #F8FAFC; font-family: 'Orbitron',sans-serif; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; display: flex; align-items: center; justify-content: center; gap: 4px; clip-path: polygon(0% 0%, calc(100% - 7px) 0%, 100% 7px, 100% 100%, 7px 100%, 0% calc(100% - 7px)); }
.ir-v2-ping-btn:hover { background: rgba(34,211,238,0.28); color: #F2EFE9; }
.ir-v2-ping-btn[data-pos="n"] { top: 4px; left: 54px; } .ir-v2-ping-btn[data-pos="e"] { top: 75px; right: 2px; }
.ir-v2-ping-btn[data-pos="s"] { bottom: 4px; left: 54px; } .ir-v2-ping-btn[data-pos="w"] { top: 75px; left: 2px; }
.ir-v2-radio-strip { display: none; position: fixed; top: 50px; left: 16px; width: min(312px, 44vw); padding: 6px 10px 7px; background: rgba(7,11,18,0.84); border: 1px solid rgba(34,211,238,0.32); border-left: 3px solid var(--ir-primary,#22D3EE); clip-path: polygon(0% 0%, calc(100% - 10px) 0%, 100% 10px, 100% 100%, 0% 100%); pointer-events: none; z-index: 42; }
.ir-v2-radio-strip[data-tone="hadal"] { border-left-color: var(--ir-accent,#F59E0B); }
.ir-v2-radio-strip[data-tone="alert"] { border-left-color: var(--ir-danger,#EF4444); }
.ir-v2-radio-head { display: flex; align-items: center; gap: 5px; font-family: 'Orbitron',sans-serif; font-size: 12px; font-weight: 700; letter-spacing: 0.12em; color: var(--ir-primary,#22D3EE); margin-bottom: 2px; }
.ir-v2-radio-strip[data-tone="hadal"] .ir-v2-radio-head { color: var(--ir-accent,#F59E0B); }
.ir-v2-radio-strip[data-tone="alert"] .ir-v2-radio-head { color: var(--ir-danger,#EF4444); }
.ir-v2-radio-text { font-size: 12px; line-height: 1.25; color: #E2F1F8; }
.ir-v2-radio-bar { margin-top: 4px; height: 2px; background: rgba(255,255,255,0.12); overflow: hidden; }
.ir-v2-radio-fill { height: 100%; width: 0%; background: var(--ir-primary,#22D3EE); }
`;

export function createV2TacticalOverlays({
  hudEl = null, rootEl = null, onChooseAugment = () => {}, onQuickPing = () => {}, onUiSound = () => {}, autoPickTimeoutSec = 12.0,
} = {}) {
  let colorblindMode = 'default', hudScale = 1.0, pingWheelOpen = false;
  let parryFlashTimer = 0, parryFlashSuccess = false;
  let activeDraftKey = '', activeDraftCards = null, draftSelectedIdx = 0, draftTimeoutRem = autoPickTimeoutSec, lastCaptionText = '';

  const headlessApi = {
    update: ({ player = null, dt = 0.016 } = {}) => {
      if (parryFlashTimer > 0) parryFlashTimer = Math.max(0, parryFlashTimer - dt);
      const draft = Array.isArray(player?.pendingAugmentDraft) && player.pendingAugmentDraft.length > 0 ? player.pendingAugmentDraft : null;
      if (draft) {
        const key = draft.map((d) => d.id).join(',');
        if (key !== activeDraftKey) { activeDraftKey = key; activeDraftCards = draft; draftSelectedIdx = 0; draftTimeoutRem = autoPickTimeoutSec; }
        draftTimeoutRem = Math.max(0, draftTimeoutRem - dt);
        if (draftTimeoutRem <= 0) headlessApi.pickDraftIndex(draftSelectedIdx);
      } else { activeDraftKey = ''; activeDraftCards = null; }
    },
    triggerParryFlash: (s = true) => { parryFlashTimer = 0.45; parryFlashSuccess = !!s; },
    openPingWheel: () => { pingWheelOpen = true; },
    closePingWheel: () => { pingWheelOpen = false; },
    isPingWheelOpen: () => pingWheelOpen,
    selectPingType: (type) => { if (!QUICK_PING_META[type]) return false; pingWheelOpen = false; onQuickPing({ type }); return true; },
    pickDraftIndex: (idx) => {
      if (!Array.isArray(activeDraftCards) || !activeDraftCards[idx]) return false;
      const chosen = activeDraftCards[idx];
      activeDraftCards = null; activeDraftKey = '';
      onChooseAugment(idx, chosen);
      return true;
    },
    hasPendingDraft: () => Array.isArray(activeDraftCards) && activeDraftCards.length > 0,
    getDraftState: () => ({ active: !!activeDraftCards, cards: activeDraftCards, selectedIdx: draftSelectedIdx, timeoutRem: draftTimeoutRem }),
    setColorblindMode: (m) => { colorblindMode = COLORBLIND_PRESETS[m] ? m : 'default'; },
    setHudScale: (s) => { hudScale = applyHudScale(null, s); },
    setPointerLocked: () => {},
    destroy: () => {},
  };
  if (typeof document === 'undefined' || !hudEl) return headlessApi;

  if (!document.getElementById('ironreef-v2-overlay-styles')) {
    const st = document.createElement('style');
    st.id = 'ironreef-v2-overlay-styles';
    st.textContent = OVERLAY_CSS;
    document.head.appendChild(st);
  }

  const reticleEl = document.createElement('div');
  reticleEl.id = 'ir-v2-reticle-rings';
  reticleEl.className = 'ir-v2-reticle aaa-reticle';
  reticleEl.dataset.hudReticle = 'true';
  reticleEl.innerHTML = `<svg viewBox="0 0 76 76" width="76" height="76" fill="none"><circle cx="38" cy="38" r="28" stroke="rgba(255,255,255,0.12)" stroke-width="1.6" stroke-dasharray="44 132" transform="rotate(-135 38 38)"/><circle id="ir-v2-parry-arc" cx="38" cy="38" r="28" stroke="#22D3EE" stroke-width="2.2" stroke-dasharray="44 132" stroke-linecap="butt" transform="rotate(-135 38 38)"/><circle cx="38" cy="38" r="23" stroke="rgba(255,255,255,0.10)" stroke-width="1.6" stroke-dasharray="36 109" transform="rotate(45 38 38)"/><circle id="ir-v2-overdrive-arc" cx="38" cy="38" r="23" stroke="#F59E0B" stroke-width="2.2" stroke-dasharray="0 145" stroke-linecap="butt" transform="rotate(45 38 38)"/><g id="ir-v2-maglock-glyph" opacity="0.18"><polyline points="30,66 38,72 46,66" stroke="#22D3EE" stroke-width="1.8"/><line x1="33" y1="64" x2="43" y2="64" stroke="#F59E0B" stroke-width="1.6"/></g></svg>`;
  hudEl.appendChild(reticleEl);

  const augBarEl = document.createElement('div');
  augBarEl.id = 'ir-v2-augment-bar';
  augBarEl.className = 'ir-v2-augment-bar';
  augBarEl.innerHTML = `<div class="ir-v2-aug-cards" id="ir-v2-aug-cards"></div><div class="ir-v2-aug-timer"><div class="ir-v2-aug-timer-fill" id="ir-v2-aug-timer-fill"></div></div>`;
  hudEl.appendChild(augBarEl);

  const pingWheelEl = document.createElement('div');
  pingWheelEl.id = 'ir-v2-ping-wheel';
  pingWheelEl.className = 'ir-v2-ping-wheel';
  pingWheelEl.innerHTML = QUICK_PING_TYPES.map((t) => {
    const m = QUICK_PING_META[t];
    return `<button class="ir-v2-ping-btn" data-ping="${m.id}" data-pos="${m.pos}" style="--ping-col:${m.color};">${PING_SVGS[m.id]}<span>${m.label}</span></button>`;
  }).join('');
  hudEl.appendChild(pingWheelEl);
  pingWheelEl.querySelectorAll('.ir-v2-ping-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); selectPingType(btn.dataset.ping); });
  });

  const radioEl = document.createElement('div');
  radioEl.id = 'ir-v2-radio-strip';
  radioEl.className = 'ir-v2-radio-strip';
  radioEl.innerHTML = `<div class="ir-v2-radio-head"><span id="ir-v2-radio-ico"></span><span id="ir-v2-radio-call">VALKYRIE-ACTUAL</span></div><div class="ir-v2-radio-text" id="ir-v2-radio-text"></div><div class="ir-v2-radio-bar"><div class="ir-v2-radio-fill" id="ir-v2-radio-fill"></div></div>`;
  hudEl.appendChild(radioEl);

  const parryArc = reticleEl.querySelector('#ir-v2-parry-arc');
  const odArc = reticleEl.querySelector('#ir-v2-overdrive-arc');
  const magEl = reticleEl.querySelector('#ir-v2-maglock-glyph');
  const augCardsHost = augBarEl.querySelector('#ir-v2-aug-cards');
  const augTimerFill = augBarEl.querySelector('#ir-v2-aug-timer-fill');
  const radioIcoEl = radioEl.querySelector('#ir-v2-radio-ico');
  const radioCallEl = radioEl.querySelector('#ir-v2-radio-call');
  const radioTextEl = radioEl.querySelector('#ir-v2-radio-text');
  const radioFillEl = radioEl.querySelector('#ir-v2-radio-fill');

  function renderDraftCards(cards) {
    if (!augCardsHost) return;
    augCardsHost.innerHTML = cards.map((raw, idx) => {
      const c = formatAugmentCard(raw, idx);
      const badge = c.completesSynergy ? '<span style="color:#FBBF24;margin-left:4px;">PAIR</span>' : '';
      return `<button class="ir-v2-aug-card" data-idx="${idx}" data-sel="${idx === draftSelectedIdx}" style="--card-col:${c.color};"><div class="ir-v2-aug-head"><span>${c.keyLabel}${badge}</span><span>${c.iconSvg}</span></div><div class="ir-v2-aug-title">${c.title}</div><div class="ir-v2-aug-chip">${c.statChip}</div></button>`;
    }).join('');
    augCardsHost.querySelectorAll('.ir-v2-aug-card').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); pickDraftIndex(Number(b.dataset.idx)); }));
  }

  function pickDraftIndex(idx) {
    if (!Array.isArray(activeDraftCards) || idx < 0 || idx >= activeDraftCards.length) return false;
    const chosen = activeDraftCards[idx];
    activeDraftCards = null; activeDraftKey = '';
    augBarEl.style.display = 'none';
    onUiSound('confirm');
    onChooseAugment(idx, chosen);
    return true;
  }

  function openPingWheel() { pingWheelOpen = true; pingWheelEl.style.display = 'block'; onUiSound('hover'); }
  function closePingWheel() { pingWheelOpen = false; pingWheelEl.style.display = 'none'; }
  function selectPingType(type) { if (!QUICK_PING_META[type]) return false; closePingWheel(); onUiSound('confirm'); onQuickPing({ type }); return true; }

  function hideAll() {
    reticleEl.style.display = 'none';
    augBarEl.style.display = 'none';
    radioEl.style.display = 'none';
    if (pingWheelOpen) closePingWheel();
  }

  function update({ player = null, screen = 'PLAYING', inLookDevMode = false, dt = 0.016, radioCaption = null, radioEnabled = true, subtitlesEnabled = true } = {}) {
    const visible = screen === 'PLAYING' && !inLookDevMode && !!player;
    if (!visible) { hideAll(); return; }
    // Keep duplicate overlapping ring layer hidden so #ir-aim-reticle is the ONE clean center firing reticle
    reticleEl.style.display = 'none';

    const preset = COLORBLIND_PRESETS[colorblindMode] || COLORBLIND_PRESETS.default;
    if (parryFlashTimer > 0) parryFlashTimer = Math.max(0, parryFlashTimer - dt);

    const pb = player.parryBuffer;
    if (parryArc) {
      let ratio = 1.0, stroke = preset.primary, width = '2.2';
      if (parryFlashTimer > 0 && parryFlashSuccess) { stroke = '#FEF08A'; width = '3.6'; }
      else if (pb?.isActive) { stroke = '#FBBF24'; width = '3.4'; }
      else if (pb?.isWardGrace) { stroke = preset.accent; width = '2.8'; }
      else if (pb && pb.cooldownTimer > 0) { ratio = Math.max(0, Math.min(1, 1 - pb.cooldownTimer / 2.4)); stroke = 'rgba(148,163,184,0.65)'; }
      const pKey = `${stroke}|${width}|${Math.round(ratio * 44)}`;
      if (parryArc._lastKey !== pKey) {
        parryArc._lastKey = pKey;
        parryArc.setAttribute('stroke', stroke); parryArc.setAttribute('stroke-width', width);
        parryArc.setAttribute('stroke-dasharray', `${Math.round(ratio * 44)} 176`);
      }
    }

    if (odArc) {
      const act = (player.overdriveTimer || 0) > 0;
      const r = act ? Math.max(0, Math.min(1, player.overdriveTimer / 8.0)) : Math.max(0, Math.min(1, (player.overdriveCharge || 0) / 100));
      const oStroke = act ? '#FEF08A' : r >= 0.99 ? preset.relic : preset.accent;
      const oWidth = act || r >= 0.99 ? '3.0' : '2.1';
      const oDash = `${Math.round(r * 36)} 145`;
      const oKey = `${oStroke}|${oWidth}|${oDash}`;
      if (odArc._lastKey !== oKey) {
        odArc._lastKey = oKey;
        odArc.setAttribute('stroke', oStroke); odArc.setAttribute('stroke-width', oWidth); odArc.setAttribute('stroke-dasharray', oDash);
      }
    }
    if (magEl) {
      const mOp = player.magLocked ? '0.96' : '0.16';
      if (magEl._lastOp !== mOp) { magEl._lastOp = mOp; magEl.setAttribute('opacity', mOp); }
    }

    const draft = Array.isArray(player.pendingAugmentDraft) && player.pendingAugmentDraft.length > 0 ? player.pendingAugmentDraft : null;
    if (draft) {
      const key = draft.map((d) => d.id).join(',');
      if (key !== activeDraftKey) { activeDraftKey = key; activeDraftCards = draft; draftSelectedIdx = 0; draftTimeoutRem = autoPickTimeoutSec; renderDraftCards(draft); }
      augBarEl.style.display = 'flex';
      draftTimeoutRem = Math.max(0, draftTimeoutRem - dt);
      if (augTimerFill) augTimerFill.style.width = `${Math.round((draftTimeoutRem / Math.max(0.1, autoPickTimeoutSec)) * 100)}%`;
      if (draftTimeoutRem <= 0) pickDraftIndex(draftSelectedIdx);
    } else if (activeDraftKey) { activeDraftKey = ''; activeDraftCards = null; augBarEl.style.display = 'none'; }

    if (radioCaption && radioEnabled && subtitlesEnabled && radioCaption.text) {
      radioEl.style.display = 'block';
      const tone = radioCaption.tone === 'hadal' || radioCaption.tone === 'alert' ? radioCaption.tone : 'pelagic';
      radioEl.dataset.tone = tone;
      const cleanTxt = sanitizeNoEmoji(radioCaption.text).split(/\s+/).filter(Boolean).slice(0, 28).join(' ');
      if (cleanTxt !== lastCaptionText) {
        lastCaptionText = cleanTxt;
        if (radioIcoEl) radioIcoEl.innerHTML = TONE_SVGS[tone] || TONE_SVGS.pelagic;
        if (radioCallEl) radioCallEl.textContent = sanitizeNoEmoji(radioCaption.callsign || 'VALKYRIE-ACTUAL').toUpperCase();
        if (radioTextEl) radioTextEl.textContent = cleanTxt;
      }
      if (radioFillEl) radioFillEl.style.width = `${Math.round(Math.max(0, Math.min(1, radioCaption.progress01 || 0)) * 100)}%`;
    } else { radioEl.style.display = 'none'; lastCaptionText = ''; }
  }

  return {
    update,
    triggerParryFlash: (s = true) => { parryFlashTimer = 0.45; parryFlashSuccess = !!s; },
    openPingWheel, closePingWheel, isPingWheelOpen: () => pingWheelOpen, selectPingType,
    pickDraftIndex, hasPendingDraft: () => Array.isArray(activeDraftCards) && activeDraftCards.length > 0,
    getDraftState: () => ({ active: !!activeDraftCards, cards: activeDraftCards, selectedIdx: draftSelectedIdx, timeoutRem: draftTimeoutRem }),
    setColorblindMode: (m) => { colorblindMode = COLORBLIND_PRESETS[m] ? m : 'default'; applyColorblindPreset(rootEl || hudEl, colorblindMode); },
    setHudScale: (s) => { hudScale = applyHudScale(hudEl, s); },
    setPointerLocked: (locked) => {
      const pe = locked ? 'none' : 'auto';
      augBarEl.style.pointerEvents = pe;
      pingWheelEl.style.pointerEvents = pe;
    },
    destroy: () => { reticleEl.remove(); augBarEl.remove(); pingWheelEl.remove(); radioEl.remove(); },
  };
}
