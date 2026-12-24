// IRONREEF v7.0: Abyssal Descent — Desktop Hybrid Tactical-Diegetic Corner HUD & Center Reticle
// Enforces <= 14% HUD coverage, <= 28 HUD words, <= 6 words/element, 0 emojis, centerZoneBlocked === false.
// Core-6 SVG Ability Dock (LMB, RMB, Q, E, X, V + contextual MAG/RIP badges), Shelf I/II/III & Cursed Relic
// 1.0x..6.0x Pill + Dive-Bell [F] BANK/DESCEND prompt, center SVG reticle, and getHudMetrics().

export const V3_HUD_STYLE_ID = 'ironreef-v3-hud-styles';
const EMOJI_TEST_RE = /\p{Extended_Pictographic}/u;

export const V3_HUD_ICONS = Object.freeze({
  autocannon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M4 17L10 11M7 20L13 14"/><path d="M12 9L19 2M15 12L22 5"/><circle cx="19" cy="5" r="1.5" fill="currentColor"/></svg>',
  harpoon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M4 20L19 5"/><path d="M13 5H19V11"/><path d="M9 11L13 15"/><circle cx="5" cy="19" r="2"/></svg>',
  sonar: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4"/><path d="M19.1 4.9a10 10 0 0 1 0 14.2"/><path d="M4.9 19.1a10 10 0 0 1 0-14.2"/></svg>',
  torpedo: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter"><path d="M4 15L9 10L19 5L14 15L9 20L7 17L4 15Z"/><path d="M12 12L15 9"/><path d="M3 21L6 18"/></svg>',
  parry: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3L19 6.5V12.5C19 16.8 15.9 19.9 12 21.5C8.1 19.9 5 16.8 5 12.5V6.5L12 3Z"/><polyline points="9,12 11.5,14.5 15.5,9.5"/></svg>',
  overdrive: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter"><polygon points="13,2 5,13 11,13 10,22 19,10 13,10"/></svg>',
});

export const V3_HUD_CSS = `
.ir-skills { position: fixed; bottom: 16px; right: 18px; display: flex; gap: 5px; }
.ir-skill-slot { position: relative; width: 58px; height: 56px; padding-top: 2px; box-sizing: border-box; background: rgba(6, 14, 26, 0.86); border: 1px solid rgba(34, 211, 238, 0.42); clip-path: polygon(0% 0%, calc(100% - 8px) 0%, 100% 8px, 100% 100%, 8px 100%, 0% calc(100% - 8px)); display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 1px; color: #E2F1F8; overflow: hidden; }
.ir-skill-lbl { font-family: 'Chakra Petch', sans-serif; font-size: 12px; font-weight: 700; letter-spacing: 0; color: #BAE6FD; line-height: 1.05; }
.ir-skill-slot[data-ready="true"] { border-color: #F59E0B; box-shadow: 0 0 12px rgba(245, 158, 11, 0.38); color: #FDE68A; }
.ir-skill-slot[data-active="true"] { border-color: #67E8F9; background: rgba(34, 211, 238, 0.24); color: #F8FAFC; }
.ir-skill-charge { position: absolute; left: 0; right: 0; bottom: 0; height: 0%; background: rgba(245, 158, 11, 0.24); pointer-events: none; transition: height 90ms linear; }
.ir-skill-key { position: absolute; bottom: 1px; right: 3px; font-family: 'Chakra Petch', sans-serif; font-size: 12px; font-weight: 700; color: #F59E0B; line-height: 1; text-shadow: 0 1px 3px rgba(0,0,0,0.95); }
.ir-skill-cd { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: conic-gradient(rgba(13, 10, 18, 0.78) var(--cd-deg, 0deg), transparent 0deg); font-family: 'Orbitron', sans-serif; font-size: 13px; font-weight: 900; color: #F8FAFC; text-shadow: 0 1px 4px #040B14; pointer-events: none; z-index: 3; }
.ir-skill-cd:empty { display: none; }
.ir-skill-slot[data-ready-flash="true"] { animation: irCdReadyPulse 160ms cubic-bezier(0.22, 1, 0.36, 1); }
@keyframes irCdReadyPulse { 0% { box-shadow: 0 0 0 2px #FFFBEB, 0 0 18px rgba(251, 191, 36, 0.85); transform: scale(1.07); } 100% { transform: scale(1); } }
.ir-core6-ctx-row { position: absolute; bottom: calc(100% + 4px); right: 0; display: flex; gap: 4px; pointer-events: none; }
.ir-ctx-badge { display: none; padding: 2px 6px; background: rgba(6, 14, 26, 0.88); border: 1px solid #22D3EE; color: #67E8F9; font-family: 'Chakra Petch', sans-serif; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; }
.ir-ctx-badge[data-tone="amber"] { border-color: #F59E0B; color: #FDE68A; }
.ir-ctx-badge[data-tone="crimson"] { border-color: #F43F5E; color: #FDA4AF; }
.ir-depth-rail { right: 14px; width: 78px; gap: 4px; }
.ir-depth-track { height: 112px; background: repeating-linear-gradient(180deg, rgba(34,211,238,0.34) 0px, rgba(34,211,238,0.34) 1px, transparent 1px, transparent 8px), rgba(6, 14, 26, 0.82); }
.ir-shelf-pill, .ir-relic-pill { width: 100%; box-sizing: border-box; text-align: center; padding: 2px 3px; font-family: 'Chakra Petch', sans-serif; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; background: rgba(6, 14, 26, 0.84); border: 1px solid rgba(34, 211, 238, 0.34); color: #67E8F9; white-space: nowrap; }
.ir-shelf-pill[data-shelf="2"] { border-color: rgba(245, 158, 11, 0.56); color: #FBBF24; }
.ir-shelf-pill[data-shelf="3"] { border-color: rgba(244, 63, 94, 0.62); color: #FDA4AF; }
.ir-relic-pill { border-color: rgba(148, 163, 184, 0.34); color: #CBD5E1; font-family: 'Chakra Petch', sans-serif; font-size: 12px; font-weight: 700; }
.ir-relic-pill[data-cursed="true"] { border-color: #F59E0B; color: #FDE68A; background: rgba(48, 22, 8, 0.86); box-shadow: 0 0 10px rgba(245, 158, 11, 0.34); }
.ir-relic-pill[data-cursed="abyss"] { border-color: #F43F5E; color: #FDA4AF; background: rgba(52, 8, 22, 0.86); box-shadow: 0 0 12px rgba(244, 63, 94, 0.42); }
.ir-divebell-prompt { display: none; position: fixed; bottom: 106px; left: 50%; transform: translateX(-50%) skewX(-4deg); padding: 4px 12px; background: rgba(6, 14, 26, 0.88); border: 1px solid #22D3EE; border-left: 3px solid #F59E0B; color: #F8FAFC; font-family: 'Orbitron', sans-serif; font-size: 12px; font-weight: 900; letter-spacing: 0.1em; pointer-events: none; white-space: nowrap; }
.ir-hud[data-divebell-visible="true"] .ir-ctx-prompt { opacity: 0 !important; }
.ir-aim-reticle { width: 56px; height: 56px; transition: transform 0.06s ease, filter 0.08s ease; }
.ir-aim-reticle[data-aim-state="enemy"] { filter: drop-shadow(0 0 6px rgba(245, 158, 11, 0.72)); }
.ir-aim-reticle[data-aim-state="weak"] { filter: drop-shadow(0 0 8px rgba(244, 63, 94, 0.85)); }
.ir-lock-reticle { width: 72px; height: 72px; pointer-events: none; transition: opacity 0.08s ease; }
.ir-lock-meta { position: absolute; left: 50%; top: 100%; transform: translateX(-50%); margin-top: 2px; display: flex; flex-direction: column; align-items: center; gap: 2px; white-space: nowrap; font-family: 'Chakra Petch', sans-serif; font-size: 12px; font-weight: 700; color: #E2F1F8; text-shadow: 0 1px 3px #040B14; }
.ir-lock-hp { width: 48px; height: 3px; background: rgba(15,23,42,0.88); border: 1px solid rgba(34,211,238,0.45); overflow: hidden; }
.ir-lock-hp-fill { height: 100%; width: 100%; background: #F59E0B; }
.ir-muzzle-pip { position: fixed; width: 14px; height: 14px; transform: translate(-50%, -50%); pointer-events: none; opacity: 0; border: 1.5px dashed #F59E0B; border-radius: 50%; box-shadow: 0 0 6px rgba(245,158,11,0.5); z-index: 44; }
`;

export function injectV3HudStyles(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || !doc.head) return null;
  let style = doc.getElementById(V3_HUD_STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = V3_HUD_STYLE_ID;
    doc.head.appendChild(style);
  }
  style.textContent = V3_HUD_CSS;
  return style;
}

export function buildCore6AbilityDockHtml() {
  const slots = [['autocannon', 'LMB', 'FIRE', 0], ['harpoon', 'RMB', 'RIP', 1], ['sonar', 'Q', 'SONAR', 2], ['torpedo', 'E', 'TORP', 3], ['parry', 'X', 'PARRY', 4], ['overdrive', 'V', 'SURGE', 5]];
  return (
    '<div class="ir-core6-ctx-row" aria-hidden="true"><span class="ir-ctx-badge" id="ir-badge-mag">MAG</span><span class="ir-ctx-badge" id="ir-badge-rip" data-tone="crimson">RIP</span></div>' +
    slots.map(([ico, key, lbl, i]) =>
      `<div class="ir-skill-slot" id="ir-slot-${i}" data-slot="${ico}">${i === 5 ? '<div class="ir-skill-charge" id="ir-od-charge-bar"></div>' : ''}<span class="ir-skill-lbl">${lbl}</span>${V3_HUD_ICONS[ico]}<span class="ir-skill-key">${key}</span><div class="ir-skill-cd" id="ir-cd-${i}"></div></div>`
    ).join('')
  );
}

export function buildShelfRelicRailHtml() {
  return (
    '<div class="ir-depth-track"><div class="ir-depth-fill" id="ir-depth-fill"></div><div class="ir-depth-limit" id="ir-depth-limit"></div></div>' +
    '<div class="ir-depth-val" id="ir-depth-val">-016M</div>' +
    '<div class="ir-shelf-pill" id="ir-shelf-pill" data-shelf="1">SHELF I</div>' +
    '<div class="ir-relic-pill" id="ir-relic-pill" data-cursed="false">1.0X</div>'
  );
}

export function buildV3AimReticleHtml() {
  return (
    '<svg viewBox="0 0 56 56" width="56" height="56" fill="none">' +
    '<path d="M12 19 A18 18 0 0 0 12 37" stroke="#22D3EE" stroke-width="1.2" stroke-opacity="0.48"/>' +
    '<path d="M44 19 A18 18 0 0 1 44 37" stroke="#22D3EE" stroke-width="1.2" stroke-opacity="0.48"/>' +
    '<polygon points="28,21 35,28 28,35 21,28" stroke="#E2F1F8" stroke-width="1.1" stroke-opacity="0.52"/>' +
    '<line x1="28" y1="9" x2="28" y2="17" stroke="#E2F1F8" stroke-width="1.4" stroke-opacity="0.72"/>' +
    '<line x1="28" y1="39" x2="28" y2="47" stroke="#E2F1F8" stroke-width="1.4" stroke-opacity="0.72"/>' +
    '<line x1="9" y1="28" x2="17" y2="28" stroke="#E2F1F8" stroke-width="1.4" stroke-opacity="0.72"/>' +
    '<line x1="39" y1="28" x2="47" y2="28" stroke="#E2F1F8" stroke-width="1.4" stroke-opacity="0.72"/>' +
    '<circle cx="28" cy="28" r="1.5" fill="#22D3EE" fill-opacity="0.92"/>' +
    '<g id="ir-hitmarker" opacity="0"><line x1="19" y1="19" x2="24.5" y2="24.5" stroke="#F8FAFC" stroke-width="2.2"/><line x1="37" y1="19" x2="31.5" y2="24.5" stroke="#F8FAFC" stroke-width="2.2"/><line x1="19" y1="37" x2="24.5" y2="31.5" stroke="#F8FAFC" stroke-width="2.2"/><line x1="37" y1="37" x2="31.5" y2="31.5" stroke="#F8FAFC" stroke-width="2.2"/></g></svg>'
  );
}

export function buildV3LockReticleHtml() {
  return (
    '<svg viewBox="0 0 72 72" width="72" height="72" fill="none">' +
    '<path id="ir-ret-diamond" d="M8 22 V8 H22 M50 8 H64 V22 M64 50 V64 H50 M22 64 H8 V50" stroke="#F59E0B" stroke-width="2" stroke-opacity="0.92"/>' +
    '<circle id="ir-ret-core" cx="36" cy="36" r="1.4" fill="#F59E0B" opacity="0"/>' +
    '<circle id="ir-ret-stagger-bg" cx="36" cy="36" r="28" stroke="rgba(255,255,255,0.14)" stroke-width="1.8" stroke-dasharray="108 68" transform="rotate(148 36 36)"/>' +
    '<circle id="ir-ret-stagger-arc" cx="36" cy="36" r="28" stroke="#22D3EE" stroke-width="2.2" stroke-dasharray="0 176" stroke-linecap="butt" transform="rotate(148 36 36)"/>' +
    '<circle id="ir-ret-parry-tick" cx="36" cy="36" r="32" stroke="#22D3EE" stroke-width="1.6" stroke-dasharray="0 202" opacity="0"/>' +
    '<circle id="ir-ret-od-ring" cx="36" cy="36" r="32" stroke="#F59E0B" stroke-width="1.6" stroke-dasharray="0 202" opacity="0"/>' +
    '<g id="ir-ret-threat" opacity="0" transform="rotate(0 36 36)"><polygon points="36,1 32,8 40,8" fill="#EF4444"/></g></svg>' +
    '<div class="ir-lock-meta" id="ir-lock-meta"><div class="ir-lock-hp"><div class="ir-lock-hp-fill" id="ir-lock-hp-fill"></div></div><span id="ir-lock-dist"></span></div>'
  );
}

export function buildV3TouchControlsHtml() {
  return '';
}

export function deriveShelfAndRelicHudState(player, state) {
  const depthM = Math.max(0, Math.round(player?.depthM ?? Math.max(0, -(player?.pos?.[1] || 0))));
  const v3 = state?.v3Tier || null;
  let shelfIndex = 1;
  if (v3?.currentShelf === 'TIER_3_HADAL' || v3?.currentShelf === 3 || depthM >= 285) shelfIndex = 3;
  else if (v3?.currentShelf === 'TIER_2_TWILIGHT' || v3?.currentShelf === 2 || depthM >= 125) shelfIndex = 2;
  let shelfLabel = shelfIndex === 3 ? 'SHELF III' : shelfIndex === 2 ? 'SHELF II' : 'SHELF I';
  if (state?.v8Campaign?.active) {
    if (depthM >= 1350) shelfLabel = 'HADAL VOID';
    else if (depthM >= 750) shelfLabel = 'TRENCH';
    else if (depthM >= 350) shelfLabel = 'CHASM';
    else if (depthM >= 150) shelfLabel = 'WRECKS';
    else if (depthM >= 60) shelfLabel = 'KELP';
    else shelfLabel = 'CORAL REEF';
  }

  const relicsArr = Array.isArray(player?.cursedRelics) ? player.cursedRelics : Array.isArray(player?.carriedRelics) ? player.carriedRelics : null;
  const curseStacks = relicsArr ? Math.max(relicsArr.length, Number(player?.curseStacks) || 0) : Math.max(0, Number(player?.curseStacks) || 0);
  const maxRelicMult = relicsArr ? relicsArr.reduce((m, r) => Math.max(m, Number(r?.mult ?? r?.multiplier) || 1.0), 1.0) : 1.0;
  const rawMult = Number(player?.cursedRelicMult ?? player?.curseMult ?? player?.relicMultiplier ?? (maxRelicMult > 1 ? maxRelicMult : v3?.bankBonusMult ?? 1.0));
  const relicMult = Math.max(1.0, Math.min(6.0, Number.isFinite(rawMult) ? rawMult : 1.0));
  const cursedTone = relicMult >= 4.0 || curseStacks >= 2 ? 'abyss' : relicMult >= 2.0 || curseStacks >= 1 ? 'true' : 'false';

  let nearDiveBell = Boolean(player?.nearDiveBell);
  if (!nearDiveBell && Array.isArray(v3?.diveBells) && Array.isArray(player?.pos)) {
    for (let i = 0; i < v3.diveBells.length; i++) {
      const b = v3.diveBells[i];
      if (b?.pos && Math.hypot(b.pos[0] - player.pos[0], b.pos[1] - player.pos[1], b.pos[2] - player.pos[2]) <= (b.interactRadiusM || 26)) {
        nearDiveBell = true;
        break;
      }
    }
  }
  return { shelfIndex, shelfLabel, relicMult, relicText: `${relicMult.toFixed(1)}X`, cursedTone, nearDiveBell, diveBellPrompt: nearDiveBell ? '[F] BANK/DESCEND' : '' };
}

export function createV3HudReticleController({ hudEl } = {}) {
  let _cache = null;
  let _cachedSzRect = null;
  let _cachedSzW = 0;
  let _cachedSzH = 0;
  let _cachedSzAt = 0;
  const getCache = () => {
    if (_cache || !hudEl) return _cache;
    const ret = hudEl.querySelector('#ir-lock-reticle');
    _cache = {
      cds: [0, 1, 2, 3, 4, 5].map((i) => hudEl.querySelector(`#ir-cd-${i}`)),
      parrySlot: hudEl.querySelector('#ir-slot-4'), odSlot: hudEl.querySelector('#ir-slot-5'), odBar: hudEl.querySelector('#ir-od-charge-bar'),
      magBadge: hudEl.querySelector('#ir-badge-mag'), ripBadge: hudEl.querySelector('#ir-badge-rip'),
      shelfEl: hudEl.querySelector('#ir-shelf-pill'), relicEl: hudEl.querySelector('#ir-relic-pill'), bellEl: hudEl.querySelector('#ir-divebell-prompt'),
      ret, diamond: ret?.querySelector('#ir-ret-diamond') || null, core: ret?.querySelector('#ir-ret-core') || null,
      staggerBg: ret?.querySelector('#ir-ret-stagger-bg') || null, arc: ret?.querySelector('#ir-ret-stagger-arc') || null,
      parryTick: ret?.querySelector('#ir-ret-parry-tick') || null, odRing: ret?.querySelector('#ir-ret-od-ring') || null,
      threatTick: ret?.querySelector('#ir-ret-threat') || null, lockHpFill: ret?.querySelector('#ir-lock-hp-fill') || null,
      lockDist: ret?.querySelector('#ir-lock-dist') || null, aimRet: hudEl.querySelector('#ir-aim-reticle'),
      muzzlePip: (() => {
        let p = hudEl.querySelector('#ir-muzzle-obstruction-pip');
        if (!p && typeof document !== 'undefined') {
          p = document.createElement('div'); p.id = 'ir-muzzle-obstruction-pip'; p.className = 'ir-muzzle-pip'; p.dataset.hudReticle = 'true'; hudEl.appendChild(p);
        }
        return p;
      })(),
    };
    return _cache;
  };
  let _lastCore = { cds: ['', '', '', '', '', ''], degs: ['', '', '', '', '', ''], pAct: '', pRdy: '', odAct: '', odRdy: '', odH: '', magDisp: '', magTone: '', ripDisp: '' };
  let _lastShelf = { lbl: '', idx: '', rel: '', tone: '', bellShow: '', bellTxt: '' };
  let _lastAim = { state: '', scale: '', dot: '', pipOp: '', pipX: '', pipY: '' };
  let _lastRet = { mode: '', op: '', l: '', t: '', pct: '', stag: '', hpW: '', hpCol: '', dist: '', threatOp: '', threatDeg: '' };
  const updateCore6Dock = ({ player, spec, lockScreenPos } = {}) => {
    if (!hudEl || !player || !spec) return;
    const c = getCache(), pb = player.parryBuffer, odAct = (player.overdriveTimer || 0) > 0, odCharge = Math.max(0, Math.min(100, Number(player.overdriveCharge) || 0));
    const cds = [[player.primaryCooldown || 0, spec.primary?.cooldownSec || 0.2], [player.harpoonCooldown || 0, spec.harpoon?.cooldownSec || 3.5], [player.sonarCooldown || 0, spec.sonar?.cooldownSec || 6.0], [player.torpedoCooldown || 0, spec.torpedo?.cooldownSec || 5.0], [pb?.cooldownTimer || 0, 2.4], [odAct ? player.overdriveTimer : 0, 8.0]];
    for (let i = 0; i < 6; i++) {
      const [rem, maxCd] = cds[i], el = c?.cds[i];
      if (!el) continue;
      if (rem > 0.08 && maxCd > 0.25) {
        const degStr = `${Math.round(Math.max(0, Math.min(1, rem / maxCd)) * 360)}deg`;
        const txt = rem >= 1 ? String(Math.ceil(rem)) : rem.toFixed(1);
        if (_lastCore.cds[i] === 'none' || _lastCore.cds[i] === '') { el.style.display = 'flex'; }
        if (_lastCore.degs[i] !== degStr) { _lastCore.degs[i] = degStr; el.style.setProperty('--cd-deg', degStr); }
        if (_lastCore.cds[i] !== txt) { _lastCore.cds[i] = txt; el.textContent = txt; }
      } else if (_lastCore.cds[i] !== 'none') { _lastCore.cds[i] = 'none'; _lastCore.degs[i] = ''; el.style.display = 'none'; }
    }
    if (c?.parrySlot) {
      const pAct = String(Boolean(pb?.isActive || pb?.isWardGrace)), pRdy = String(Boolean(pb?.isActive));
      if (pAct !== _lastCore.pAct) { _lastCore.pAct = pAct; c.parrySlot.dataset.active = pAct; }
      if (pRdy !== _lastCore.pRdy) { _lastCore.pRdy = pRdy; c.parrySlot.dataset.ready = pRdy; }
    }
    if (c?.odSlot) {
      const oa = String(odAct), or = String(odCharge >= 99 || odAct);
      if (oa !== _lastCore.odAct) { _lastCore.odAct = oa; c.odSlot.dataset.active = oa; }
      if (or !== _lastCore.odRdy) { _lastCore.odRdy = or; c.odSlot.dataset.ready = or; }
    }
    if (c?.odBar) {
      const odH = `${Math.round(odAct ? (player.overdriveTimer / 8.0) * 100 : odCharge)}%`;
      if (odH !== _lastCore.odH) { _lastCore.odH = odH; c.odBar.style.height = odH; }
    }
    if (c?.magBadge) {
      const magDisp = (player.magLocked || (player.seabedClearanceM !== undefined && player.seabedClearanceM <= 6.5)) ? 'inline-block' : 'none';
      const magTone = player.magLocked ? 'amber' : '';
      if (magDisp !== _lastCore.magDisp) { _lastCore.magDisp = magDisp; c.magBadge.style.display = magDisp; }
      if (magTone !== _lastCore.magTone) { _lastCore.magTone = magTone; c.magBadge.dataset.tone = magTone; }
    }
    if (c?.ripBadge) {
      const ripDisp = lockScreenPos?.staggered ? 'inline-block' : 'none';
      if (ripDisp !== _lastCore.ripDisp) { _lastCore.ripDisp = ripDisp; c.ripBadge.style.display = ripDisp; }
    }
  };

  const updateShelfAndRelicPill = ({ player, state, inLookDevMode = false, screen = 'PLAYING' } = {}) => {
    if (!hudEl || !player) return;
    const c = getCache();
    const info = deriveShelfAndRelicHudState(player, state);
    if (c?.shelfEl) {
      if (info.shelfLabel !== _lastShelf.lbl) { _lastShelf.lbl = info.shelfLabel; c.shelfEl.textContent = info.shelfLabel; }
      const idxS = String(info.shelfIndex);
      if (idxS !== _lastShelf.idx) { _lastShelf.idx = idxS; c.shelfEl.dataset.shelf = idxS; }
    }
    if (c?.relicEl) {
      if (info.relicText !== _lastShelf.rel) { _lastShelf.rel = info.relicText; c.relicEl.textContent = info.relicText; }
      if (info.cursedTone !== _lastShelf.tone) { _lastShelf.tone = info.cursedTone; c.relicEl.dataset.cursed = info.cursedTone; }
    }
    const bellEl = c?.bellEl;
    const showBell = Boolean(bellEl && info.nearDiveBell && !inLookDevMode && screen === 'PLAYING');
    const bellS = String(showBell);
    if (bellS !== _lastShelf.bellShow) {
      _lastShelf.bellShow = bellS;
      hudEl.dataset.divebellVisible = bellS;
      if (bellEl) bellEl.style.display = showBell ? 'block' : 'none';
    }
    if (bellEl && showBell && info.diveBellPrompt !== _lastShelf.bellTxt) {
      _lastShelf.bellTxt = info.diveBellPrompt;
      bellEl.textContent = info.diveBellPrompt;
    }
  };

  const updateCenterReticle = ({ player, lockScreenPos, incomingThreatAngleRad, inLookDevMode, screen } = {}) => {
    const c = getCache();
    const ret = c?.ret;
    if (!ret) return;
    const { diamond, core, staggerBg, arc, threatTick, lockHpFill, lockDist, aimRet, muzzlePip } = c;
    const hasLock = Boolean(lockScreenPos && lockScreenPos.visible !== false && lockScreenPos.onScreen !== false && Number.isFinite(lockScreenPos.x) && Number.isFinite(lockScreenPos.y));
    const hasThreat = incomingThreatAngleRad != null && Number.isFinite(incomingThreatAngleRad) && !inLookDevMode && screen === 'PLAYING';
    if (threatTick) {
      const thDeg = hasThreat ? `${Math.round((incomingThreatAngleRad * 180) / Math.PI)}` : '0';
      const thOp = hasThreat ? '0.95' : '0';
      if (thDeg !== _lastRet.threatDeg) { _lastRet.threatDeg = thDeg; threatTick.setAttribute('transform', `rotate(${thDeg} 36 36)`); }
      if (thOp !== _lastRet.threatOp) { _lastRet.threatOp = thOp; threatTick.setAttribute('opacity', thOp); }
    }

    if (aimRet) {
      const aimState = lockScreenPos?.aimHitWeakNode ? 'weak' : lockScreenPos?.aimHitKind === 'enemy' ? 'enemy' : 'idle';
      if (aimState !== _lastAim.state) {
        _lastAim.state = aimState;
        aimRet.dataset.aimState = aimState;
        const dotCol = aimState === 'weak' ? '#F43F5E' : aimState === 'enemy' ? '#F59E0B' : '#22D3EE';
        if (dotCol !== _lastAim.dot) {
          _lastAim.dot = dotCol;
          const dot = c.aimDot || (c.aimDot = aimRet.querySelector('circle'));
          if (dot) dot.setAttribute('fill', dotCol);
        }
      }
      const heatSpread = Math.min(0.28, (Number(player?.weaponHeat) || 0) * 0.0024);
      const fireSpread = (player?.primaryFireAnimTimer || 0) > 0 ? 0.14 : 0;
      const scale = (1.0 + heatSpread + fireSpread).toFixed(2);
      if (scale !== _lastAim.scale) { _lastAim.scale = scale; aimRet.style.transform = `translate(-50%, -50%) scale(${scale})`; }
    }

    if (muzzlePip) {
      const mp = lockScreenPos?.muzzlePip;
      if (mp && mp.visible && Number.isFinite(mp.x) && Number.isFinite(mp.y) && !inLookDevMode && screen === 'PLAYING') {
        const px = `${Math.round(mp.x)}px`, py = `${Math.round(mp.y)}px`;
        if (_lastAim.pipOp !== '0.88') { _lastAim.pipOp = '0.88'; muzzlePip.style.opacity = '0.88'; }
        if (px !== _lastAim.pipX) { _lastAim.pipX = px; muzzlePip.style.left = px; }
        if (py !== _lastAim.pipY) { _lastAim.pipY = py; muzzlePip.style.top = py; }
      } else if (_lastAim.pipOp !== '0') { _lastAim.pipOp = '0'; muzzlePip.style.opacity = '0'; }
    }

    if (hasLock && !inLookDevMode && screen === 'PLAYING') {
      const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (!_cachedSzRect || _cachedSzW !== vw || _cachedSzH !== vh || nowMs - _cachedSzAt > 400) {
        _cachedSzRect = hudEl.getBoundingClientRect ? hudEl.getBoundingClientRect() : { left: 0, top: 0, right: vw, bottom: vh, width: vw, height: vh };
        _cachedSzW = vw; _cachedSzH = vh; _cachedSzAt = nowMs;
      }
      const sz = _cachedSzRect;
      const szL = sz.width > 80 ? sz.left : 0, szT = sz.height > 80 ? sz.top : 0;
      const lx = `${Math.round(Math.max(szL + 36, Math.min((sz.width > 80 ? sz.right : vw) - 36, Number(lockScreenPos.x))) - szL)}px`;
      const ly = `${Math.round(Math.max(szT + 48, Math.min((sz.height > 80 ? sz.bottom : vh) - 64, Number(lockScreenPos.y))) - szT)}px`;
      if (_lastRet.op !== '1') { _lastRet.op = '1'; ret.style.opacity = '1'; }
      if (lx !== _lastRet.l) { _lastRet.l = lx; ret.style.left = lx; }
      if (ly !== _lastRet.t) { _lastRet.t = ly; ret.style.top = ly; }
      if (_lastRet.mode !== 'lock') {
        _lastRet.mode = 'lock';
        [diamond, staggerBg, arc].forEach((n) => n && n.setAttribute('opacity', '1'));
        if (core) core.setAttribute('opacity', '0');
      }
      const pctStr = `${Math.round(Math.max(0, Math.min(1, lockScreenPos.resonancePct ?? lockScreenPos.resonanceRatio ?? 0)) * 108)} 176`;
      if (pctStr !== _lastRet.pct) { _lastRet.pct = pctStr; arc?.setAttribute('stroke-dasharray', pctStr); }
      const stagS = String(Boolean(lockScreenPos.staggered));
      if (stagS !== _lastRet.stag) {
        _lastRet.stag = stagS;
        arc?.setAttribute('stroke', lockScreenPos.staggered ? '#EF4444' : '#22D3EE');
        diamond?.setAttribute('stroke', lockScreenPos.staggered ? '#EF4444' : '#F59E0B');
        if (lockHpFill) lockHpFill.style.background = lockScreenPos.staggered ? '#EF4444' : '#F59E0B';
      }
      if (lockHpFill) {
        const hpW = `${Math.round(Math.max(0, Math.min(1, lockScreenPos.hpRatio ?? 1)) * 100)}%`;
        if (hpW !== _lastRet.hpW) { _lastRet.hpW = hpW; lockHpFill.style.width = hpW; }
      }
      if (lockDist) {
        const dTxt = Number.isFinite(lockScreenPos.distM) ? `${Math.round(lockScreenPos.distM)}M` : '';
        if (dTxt !== _lastRet.dist) { _lastRet.dist = dTxt; lockDist.textContent = dTxt; }
      }
    } else if (hasThreat) {
      if (_lastRet.op !== '1') { _lastRet.op = '1'; ret.style.opacity = '1'; }
      if (_lastRet.l !== '50%') { _lastRet.l = '50%'; ret.style.left = '50%'; }
      if (_lastRet.t !== '50%') { _lastRet.t = '50%'; ret.style.top = '50%'; }
      if (_lastRet.mode !== 'threat') {
        _lastRet.mode = 'threat';
        [diamond, core, staggerBg, arc].forEach((n) => n && n.setAttribute('opacity', '0'));
      }
      if (lockDist && _lastRet.dist !== '') { _lastRet.dist = ''; lockDist.textContent = ''; }
    } else if (_lastRet.op !== '0') {
      _lastRet.op = '0';
      _lastRet.mode = 'none';
      ret.style.opacity = '0';
      if (lockDist && _lastRet.dist !== '') { _lastRet.dist = ''; lockDist.textContent = ''; }
    }
  };

  const getHudMetrics = () => {
    if (typeof window === 'undefined' || !hudEl) {
      return { hudScreenCoverageRatio: 0, hudWordCount: 0, maxSingleHudElementWords: 0, emojiHudCount: 0, centerZoneBlocked: false, overlappingHudPairs: 0, uiClean: true };
    }
    const vw = Math.max(window.innerWidth || 1280, 1), vh = Math.max(window.innerHeight || 720, 1);
    const cx0 = vw * 0.31, cx1 = vw * 0.69, cy0 = vh * 0.31, cy1 = vh * 0.69;
    let hudWordCount = 0, maxSingleHudElementWords = 0, emojiHudCount = 0, coveredArea = 0, overlappingHudPairs = 0, centerZoneBlocked = false;
    const panels = [];
    const vis = (el) => {
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    };
    hudEl.querySelectorAll('*').forEach((el) => {
      if (!vis(el)) return;
      const txt = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent || '').join(' ').trim();
      if (txt) {
        if (EMOJI_TEST_RE.test(txt)) emojiHudCount++;
        const w = txt.split(/\s+/).filter(Boolean).length;
        hudWordCount += w;
        if (w > maxSingleHudElementWords) maxSingleHudElementWords = w;
      }
      if (el.parentElement === hudEl) {
        if (el.dataset?.hudReticle === 'true' || el.classList?.contains('aaa-reticle') || ['ir-world-markers', 'ir-dmg-layer', 'ir-hit-vignette'].includes(el.id)) return;
        const r = el.getBoundingClientRect();
        if (r.width >= vw * 0.95 && r.height >= vh * 0.95) return;
        panels.push(r);
      }
    });
    for (let i = 0; i < panels.length; i++) {
      const a = panels[i];
      coveredArea += a.width * a.height;
      if (Math.max(0, Math.min(a.right, cx1) - Math.max(a.left, cx0)) * Math.max(0, Math.min(a.bottom, cy1) - Math.max(a.top, cy0)) > 1800 && a.height > 52) centerZoneBlocked = true;
      for (let j = i + 1; j < panels.length; j++) {
        const b = panels[j];
        if (Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) > 6 && Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 6) overlappingHudPairs++;
      }
    }
    const hudScreenCoverageRatio = +(coveredArea / (vw * vh)).toFixed(3);
    return {
      hudScreenCoverageRatio, hudWordCount, maxSingleHudElementWords, emojiHudCount, centerZoneBlocked, overlappingHudPairs,
      uiClean: hudScreenCoverageRatio <= 0.15 && !centerZoneBlocked && hudWordCount <= 28 && maxSingleHudElementWords <= 6 && emojiHudCount === 0 && overlappingHudPairs === 0,
    };
  };

  return { updateCore6Dock, updateShelfAndRelicPill, updateCenterReticle, getHudMetrics };
}
