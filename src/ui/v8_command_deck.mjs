// Ironreef v16.0: Streamlined 5-Tab Bathysphere Tactical Glass Command Deck (<= 350 LOC).
// Tabs: MAP [M], SUIT & SKILLS [U/I], CRAFT & GEAR [K], LOGBOOK [J], SYSTEM [ESC].
// Zero GPU blur passes, zero mask-image compositing, safe obsidian-cream tokens, zero emojis.

import { V13_ALL_DIVE_BELLS } from '../sim/v13_sovereign_campaign.mjs';
import { WORLD_TIERS, advanceWorldTier } from '../sim/v10_economy_and_endgame.mjs';
import { createV8BathymetricMap } from './v8_bathymetric_map.mjs';
import { bindV8JournalAudioButtons, buildV8AudioLogsListHtml, buildV8JournalHtml } from './v8_story_journal.mjs';
import { bindV12HangarEvents, buildV12HangarHtml } from './v12_hangar_advancement_ui.mjs';
import { buildV16SkillGraphHtml, bindV16SkillGraphEvents } from './v16_skill_graph_ui.mjs';
import {
  bindV16CraftEvents, bindV16LogbookEvents, bindV16SystemEvents,
  buildV16CraftHtml, buildV16LogbookHtml, buildV16SystemHtml,
} from './v16_craft_and_logbook_ui.mjs';
import { svgIcon } from './v16_svg_icons.mjs';
import { ModalFocusStack } from './v10_focus_and_gamepad_nav.mjs';

export const V8_DECK_STYLE_ID = 'ironreef-v8-deck-styles';

const DECK_CSS = `
.ir-v8-deck { position:fixed; top:0; bottom:0; left:50%; transform:translateX(-50%); width:min(100vw,calc(100vh * 16 / 9)); z-index:82; display:none; flex-direction:column; background-color:rgba(10,16,21,0.95); background-image:repeating-linear-gradient(0deg,rgba(34,211,238,0.024) 0 1px,transparent 1px 6px),repeating-linear-gradient(90deg,rgba(34,211,238,0.024) 0 1px,transparent 1px 28px); color:#F2EFE9; font-family:'Chakra Petch',system-ui,sans-serif; opacity:0; transition:opacity 180ms cubic-bezier(0.22,1,0.36,1); }
.ir-v8-deck[data-open="true"] { display:flex; opacity:1; }
.ir-v8-deck[data-tab="hangar"] { background:linear-gradient(90deg,rgba(10,16,21,0.90) 0%,rgba(17,27,36,0.74) 42%,rgba(10,16,21,0.0) 64%,rgba(10,16,21,0.0) 100%); pointer-events:none; }
.ir-v8-deck[data-tab="hangar"] .ir-v8-deck-top,.ir-v8-deck[data-tab="hangar"] .ir-v8-hangar-pane,.ir-v8-deck[data-tab="hangar"] .ir-v16-subbar { pointer-events:auto; }
.ir-v8-deck-top { display:flex; align-items:center; justify-content:space-between; gap:14px; padding:12px 26px; border-bottom:1px solid rgba(34,211,238,0.32); background:#0D0A12; }
.ir-v8-tabs { display:flex; gap:8px; flex-wrap:wrap; }
.ir-v8-tab { display:inline-flex; align-items:center; gap:7px; padding:8px 16px; background:#111B24; border:1px solid rgba(143,167,181,0.36); color:#E6F0F5; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.08em; cursor:pointer; clip-path:polygon(8px 0%,100% 0%,calc(100% - 8px) 100%,0% 100%); transition:none; }
.ir-v8-tab[data-active="true"],.ir-v8-tab.is-active { border-color:#F59E0B; color:#FDE68A; background:rgba(245,158,11,0.18); box-shadow:inset 0 0 12px rgba(245,158,11,0.18); }
.ir-v8-tab-key { font-size:12px; color:#67E8F9; opacity:0.9; }
.ir-v8-close { padding:7px 14px; background:#111B24; border:1px solid rgba(34,211,238,0.48); color:#67E8F9; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.09em; cursor:pointer; }
.ir-v8-deck-body { flex:1; display:flex; min-height:0; padding:16px 26px; gap:18px; overflow:hidden; }
.ir-v8-map-left { flex:1.7; display:flex; flex-direction:column; gap:10px; min-width:0; min-height:0; scrollbar-width:thin; scrollbar-color:#22D3EE #0A1015; }
.ir-v8-map-canvas-wrap { flex:1; min-height:320px; position:relative; }
.ir-v8-bell-bar { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:5px; }
.ir-v8-bell-btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; padding:5px 8px; background:#111B24; border:1px solid rgba(245,158,11,0.55); color:#FDE68A; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.04em; cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-align:center; font-variant-numeric:tabular-nums; }
.ir-v8-bell-btn:disabled { border-color:rgba(143,167,181,0.34); color:#8FA7B5; cursor:not-allowed; }
.ir-v8-map-right { flex:1; overflow-y:auto; max-width:420px; padding-bottom:16px; display:flex; flex-direction:column; gap:10px; scrollbar-width:thin; scrollbar-color:#22D3EE #0A1015; }
.ir-v8-journal-wrap { display:flex; flex-direction:column; gap:10px; width:100%; overflow-y:auto; padding-bottom:12px; }
.ir-v8-j-card { background:rgba(17,27,36,0.92); border:1px solid rgba(34,211,238,0.28); border-left:3px solid #22D3EE; padding:9px 12px; clip-path:polygon(0 0,calc(100% - 10px) 0,100% 10px,100% 100%,0 100%); }
.ir-v8-j-active { border-left-color:#F59E0B; }
.ir-v8-j-eyebrow { font-family:'Orbitron',sans-serif; font-size:12px; letter-spacing:0.10em; color:#FDE68A; }
.ir-v8-j-title { font-family:'Orbitron',sans-serif; font-size:15px; font-weight:800; color:#F2EFE9; margin:2px 0 6px; }
.ir-v8-j-sum { font-size:12.5px; line-height:1.4; color:#E6F0F5; margin:0 0 8px; }
.ir-v8-j-sub { font-family:'Orbitron',sans-serif; font-size:12px; letter-spacing:0.09em; color:#67E8F9; margin-bottom:7px; }
.ir-v8-steps { display:flex; flex-direction:column; gap:5px; }
.ir-v8-step { display:flex; align-items:center; gap:8px; font-size:12px; color:#E6F0F5; }
.ir-v8-step[data-state="done"] { color:#5EEAD4; text-decoration:line-through; opacity:0.8; }
.ir-v8-step-dot { width:8px; height:8px; border-radius:50%; background:#8FA7B5; flex-shrink:0; }
.ir-v8-step[data-state="now"] .ir-v8-step-dot { background:#F59E0B; box-shadow:0 0 8px #F59E0B; }
.ir-v8-step[data-state="done"] .ir-v8-step-dot { background:#22D3EE; }
.ir-v8-dossier-row { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
.ir-v8-dossier { background:#0A1015; border:1px solid rgba(34,211,238,0.30); padding:4px; text-align:center; }
.ir-v8-dossier-img { width:100%; max-height:46px; aspect-ratio:1/1; object-fit:cover; background:#111B24; }
.ir-v8-dossier-name { font-size:12px; font-weight:700; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.ir-v8-logs-list { display:flex; flex-direction:column; gap:6px; overflow-y:auto; padding-bottom:10px; }
.ir-v8-log-btn { display:flex; align-items:center; gap:8px; width:100%; text-align:left; background:#0A1015; border:1px solid rgba(34,211,238,0.28); padding:7px 9px; color:#E6F0F5; cursor:pointer; }
.ir-v8-log-play { color:#22D3EE; font-size:12px; flex-shrink:0; }
.ir-v8-log-meta { display:flex; flex-direction:column; font-size:12px; line-height:1.25; min-width:0; flex:1; }
.ir-v8-log-title { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:block; }
.ir-v8-hangar-pane { width:min(540px,46%); display:flex; flex-direction:column; gap:10px; overflow-y:auto; padding-right:8px; }
.ir-v8-frame-row { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.ir-v8-pill { padding:8px 10px; background:#111B24; border:1px solid rgba(34,211,238,0.34); color:#E6F0F5; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; cursor:pointer; text-align:center; }
.ir-v8-pill[data-active="true"] { border-color:#F59E0B; color:#FDE68A; background:rgba(245,158,11,0.18); }
.ir-v8-weap-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.ir-v8-weap-card { position:relative; background:#0A1015; border:1px solid rgba(143,167,181,0.34); padding:12px 9px 9px; text-align:left; color:#E6F0F5; display:flex; flex-direction:column; gap:4px; }
.ir-v8-weap-card[data-equipped="true"] { border-color:#F59E0B; background:rgba(245,158,11,0.14); }
.ir-v8-eq-badge { display:none; position:absolute; top:0; left:0; padding:1px 6px; background:#F59E0B; color:#0A1015; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:900; }
.ir-v8-weap-card[data-equipped="true"] .ir-v8-eq-badge { display:inline-block; }
.ir-v8-weap-ico { color:#67E8F9; height:22px; display:flex; align-items:center; }
.ir-v8-weap-card strong { font-family:'Orbitron',sans-serif; font-size:12px; color:#F2EFE9; }
.ir-v8-weap-card small { font-size:12px; color:#8FA7B5; }
.ir-v8-livery-row { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
.ir-v8-livery-btn { display:flex; align-items:center; gap:7px; padding:6px 8px; background:#0A1015; border:1px solid rgba(143,167,181,0.34); color:#E6F0F5; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; cursor:pointer; }
.ir-v8-livery-btn[data-active="true"] { border-color:#F59E0B; color:#FDE68A; }
.ir-v8-liv-dot { width:16px; height:16px; border:1px solid rgba(242,239,233,0.45); flex-shrink:0; }
.ir-v8-stat-track { flex:1; height:8px; background:#0A1015; border:1px solid rgba(34,211,238,0.32); }
.ir-v8-stat-fill { height:100%; background:#22D3EE; }
.ir-v8-depth-tiers { display:grid; grid-template-columns:repeat(5,1fr); gap:5px; }
.ir-v8-depth-chip { text-align:center; border:1px solid rgba(143,167,181,0.34); font-family:'Orbitron',sans-serif; font-size:12px; color:#E6F0F5; background:#0A1015; }
.ir-v8-depth-chip[data-active="true"] { border-color:#F59E0B; color:#FDE68A; background:rgba(245,158,11,0.16); }
.ir-v8-role-card { background:#0A1015; border:1px solid rgba(34,211,238,0.28); padding:9px 12px; }
.ir-v16-subbar { display:grid; grid-template-columns:1fr 1fr; gap:8px; max-width:540px; flex-shrink:0; }
.ir-v16-ore-card { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px; background:#0A1015; border:1px solid rgba(143,167,181,0.28); }
.ir-v16-badge { padding:2px 6px; background:#111B24; border:1px solid rgba(245,158,11,0.45); color:#FDE68A; font-family:'Orbitron',sans-serif; font-size:12px; font-variant-numeric:tabular-nums; }
.ir-v16-opt-tag { padding:1px 6px; background:rgba(45,212,191,0.16); border:1px solid #2DD4BF; color:#5EEAD4; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; }
.ir-v8-orbit-hint { position:fixed; bottom:18px; right:32px; padding:4px 12px; background:rgba(10,16,21,0.88); border:1px solid rgba(34,211,238,0.34); color:#E6F0F5; font-family:'Orbitron',sans-serif; font-size:12px; letter-spacing:0.10em; pointer-events:none; display:none; }
.ir-v8-deck-foot { display:flex; align-items:center; justify-content:space-between; padding:6px 26px; border-top:1px solid rgba(34,211,238,0.24); background:#0D0A12; font-size:12px; color:#8FA7B5; letter-spacing:0.06em; }
.ir-v8-deck[data-tab="hangar"] .ir-v8-deck-foot { display:none; }
.ir-v8-deck[data-open="true"][data-tab="hangar"] .ir-v8-orbit-hint { display:block; }
body[data-v8-deck-open="true"] .ir-hud,body[data-v8-deck-open="true"] #ir-hud,body[data-v8-deck-open="true"] .ir-skills,body[data-v8-deck-open="true"] .ir-depth-rail,body[data-v8-deck-open="true"] #ir-lock-reticle,body[data-v8-deck-open="true"] #ir-aim-reticle,body[data-v8-deck-open="true"] #ir-v12-radar,body[data-v8-deck-open="true"] #ir-v12-wp,body[data-v8-deck-open="true"] #ir-v12-coach,body[data-v8-deck-open="true"] #ir-v12-badges,body[data-v8-deck-open="true"] #ir-v8-obj,body[data-v8-deck-open="true"] #ir-v8-comms,body[data-v8-deck-open="true"] #ir-v8-heat-box,body[data-v8-deck-open="true"] .ir-compass { opacity:0 !important; pointer-events:none !important; visibility:hidden !important; }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V8_DECK_STYLE_ID);
  if (!s) { s = document.createElement('style'); s.id = V8_DECK_STYLE_ID; document.head.appendChild(s); }
  s.textContent = DECK_CSS;
}

const TABS = [
  ['map', 'MAP', 'M'], ['suit', 'SUIT & SKILLS', 'U/I'],
  ['craft', 'CRAFT & GEAR', 'K'], ['logbook', 'LOGBOOK', 'J'], ['system', 'SYSTEM', 'ESC'],
];
const FOOT_HINTS = {
  map: '[WHEEL] ZOOM · [DRAG] PAN · [CLICK] PIN WAYPOINT',
  suit: '[CLICK] UNLOCK SKILL OR UPGRADE CHASSIS',
  craft: '[CLICK] SELL ORE · CRAFT KIT · OVERFORGE',
  logbook: '[PILLS] STORY / SIDE GOALS / CODEX',
  system: '[CLICK] SETTINGS, CO-OP OR OPERATIONS',
};

export function createV8CommandDeck({
  mountEl = null, getSnapshot = () => ({}),
  onSelectFrame = () => {}, onSelectLivery = () => {}, onEquipWeapon = () => {},
  onFastTravel = () => {}, onSetWaypoint = () => {}, onPlayAudioLog = () => {},
  onOpenLegacyScreen = () => {}, onStartOperation = () => {}, onStartTraining = () => {},
  onPurchaseSink = () => {}, onUpgradeSuit = () => {}, onSetWorldTier = () => {},
  onClose = () => {}, onTabAudio = () => {}, v12Handlers = {},
} = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return { open: () => {}, close: () => {}, toggle: () => {}, isOpen: () => false, getTab: () => 'map', destroy: () => {} };
  }
  injectStyle();

  let opened = false, activeTab = 'map', suitSub = 'skills', logSub = 'story', journalSearch = '', activeLogKey = null;
  const focusStack = new ModalFocusStack();
  const mapCtrl = createV8BathymetricMap({
    onSelectFastTravel: (bellId) => { onFastTravel(bellId); close(); },
    onSetCustomWaypoint: (wp) => { onSetWaypoint(wp); refreshMapPanelInPlace(); },
  });

  const el = document.createElement('div');
  el.className = 'ir-v8-deck'; el.id = 'ir-v8-command-deck'; el.dataset.open = 'false'; el.dataset.tab = 'map';
  const tabsHtml = TABS.map(([id, lbl, key]) =>
    `<button class="ir-v8-tab" role="tab" data-v8tab="${id}" type="button">${svgIcon(id, 16)} <span>${lbl}</span> <span class="ir-v8-tab-key">[${key}]</span></button>`).join('');
  el.innerHTML = `
    <div class="ir-v8-deck-top"><div class="ir-v8-tabs" role="tablist" aria-label="Command Deck Tabs">${tabsHtml}</div>
      <button class="ir-v8-close" id="ir-v8-deck-close" type="button">CLOSE [ESC]</button></div>
    <div class="ir-v8-deck-body" id="ir-v8-deck-body"></div>
    <div class="ir-v8-deck-foot"><span>[ESC/B] CLOSE · [M/U/I/K/J] TABS</span><span style="display:inline-flex;align-items:center;gap:12px;"><button class="ir-v8-bell-btn" id="ir-v8-glyph-btn" type="button" style="padding:2px 8px;border-color:rgba(103,232,249,0.45);color:#BAE6FD;">GLYPHS: KBM</button><span id="ir-v8-foot-hint"></span></span></div>
    <div class="ir-v8-orbit-hint" aria-hidden="true">DRAG TO ORBIT MECH</div>`;
  mountEl.appendChild(el);

  const bodyEl = el.querySelector('#ir-v8-deck-body');
  const footHintEl = el.querySelector('#ir-v8-foot-hint');
  const tabBtns = Array.from(el.querySelectorAll('[data-v8tab]'));
  el.querySelector('#ir-v8-deck-close')?.addEventListener('click', () => close());
  const glyphBtn = el.querySelector('#ir-v8-glyph-btn');
  const GLYPH_MODES = ['KBM', 'XBOX', 'PS5']; let glyphIdx = 0;
  glyphBtn?.addEventListener('click', () => {
    glyphIdx = (glyphIdx + 1) % 3; const m = GLYPH_MODES[glyphIdx]; glyphBtn.textContent = `GLYPHS: ${m}`;
    if (document.body?.dataset) document.body.dataset.inputDevice = m === 'KBM' ? 'kbm' : m === 'XBOX' ? 'xbox' : 'playstation';
    onTabAudio();
  });

  const resolveTabAlias = (tab) => {
    if (tab === 'hangar') return ['suit', 'hangar'];
    if (tab === 'skills') return ['suit', 'skills'];
    if (tab === 'rewards' || tab === 'craft') return ['craft', suitSub];
    if (tab === 'journal' || tab === 'logbook') return ['logbook', suitSub];
    if (tab === 'ops' || tab === 'system') return ['system', suitSub];
    if (tab === 'suit') return ['suit', suitSub];
    return ['map', suitSub];
  };
  const effectiveTabKey = () => (activeTab === 'suit' ? suitSub : activeTab);

  for (const b of tabBtns) {
    b.addEventListener('click', () => {
      onTabAudio();
      activeTab = b.dataset.v8tab;
      b.blur?.();
      syncDeckAttrs();
      renderBody();
    });
  }
  function syncDeckAttrs() {
    const eff = effectiveTabKey();
    el.dataset.tab = eff;
    document.body.dataset.v8DeckTab = eff;
    for (const b of tabBtns) {
      const isAct = b.dataset.v8tab === activeTab;
      b.dataset.active = String(isAct);
      b.classList.toggle('is-active', isAct);
      b.setAttribute('aria-selected', String(isAct));
    }
    if (footHintEl) footHintEl.textContent = FOOT_HINTS[activeTab] || FOOT_HINTS.map;
  }

  function refreshMapPanelInPlace() {
    const snap = getSnapshot() || {};
    mapCtrl.setSnapshot(snap);
    const rightEl = bodyEl.querySelector('.ir-v8-map-right');
    if (rightEl) {
      rightEl.innerHTML = buildV8JournalHtml({ v8Campaign: snap.v8Campaign || {}, v12Quests: snap.v12Quests, compactForMap: true });
      for (const qb of rightEl.querySelectorAll('[data-track-quest]')) qb.addEventListener('click', () => { v12Handlers.onTrackQuest?.(qb.dataset.trackQuest); refreshMapPanelInPlace(); });
    }
    const clearBtn = bodyEl.querySelector('#ir-v8-clear-pin');
    if (clearBtn) clearBtn.style.display = Array.isArray(snap.v8Campaign?.customWaypoint) ? '' : 'none';
  }

  function refreshLogsInPlace(q) {
    journalSearch = q;
    const listEl = bodyEl.querySelector('.ir-v8-logs-list');
    const bundle = buildV8AudioLogsListHtml({ v8Campaign: getSnapshot()?.v8Campaign || {}, searchQuery: journalSearch, activeLogKey });
    if (listEl) {
      listEl.innerHTML = bundle.html;
      bindV8JournalAudioButtons(listEl, (k, meta) => { activeLogKey = activeLogKey === k ? null : k; onPlayAudioLog(k, meta); refreshLogsInPlace(journalSearch); });
    }
  }

  function renderBody() {
    const snap = getSnapshot() || {};
    const v8 = snap.v8Campaign || {};
    const prevScroll = bodyEl.querySelector('.ir-v8-hangar-pane')?.scrollTop || 0;
    if (activeTab !== 'map') mapCtrl.unmount();

    if (activeTab === 'map') {
      const unlockedBells = new Set([...(v8.unlockedDiveBellIds || ['dry_dock_hub']), ...(snap.v13Campaign?.unlockedExtraBells || [])]);
      const bellsHtml = Object.values(V13_ALL_DIVE_BELLS).map((bl) => {
        const ok = unlockedBells.has(bl.id);
        const shortLbl = bl.label.replace(/^SUBMERGED |^DIVE-BELL |^BELL |^CARTEL /i, '').replace(/SINGULARITY .*/i, 'SINGULARITY').replace(/FOUNDRY .*/i, 'FOUNDRY');
        return `<button class="ir-v8-bell-btn" data-bell-id="${bl.id}" ${ok ? '' : 'disabled'} type="button">${ok ? '' : 'LOCK: '}${shortLbl}</button>`;
      }).join('');
      bodyEl.innerHTML = `<div class="ir-v8-map-left"><div class="ir-v8-map-canvas-wrap" id="ir-v8-map-slot"></div><div class="ir-v8-bell-bar">${bellsHtml}<button class="ir-v8-bell-btn" id="ir-v8-clear-pin" type="button" style="border-color:#38BDF8;color:#BAE6FD;display:${Array.isArray(v8.customWaypoint) ? '' : 'none'};">CLEAR PIN</button></div></div>
        <div class="ir-v8-map-right">${buildV8JournalHtml({ v8Campaign: v8, v12Quests: snap.v12Quests, compactForMap: true })}</div>`;
      mapCtrl.mount(bodyEl.querySelector('#ir-v8-map-slot'));
      mapCtrl.render(snap);
      bodyEl.querySelector('#ir-v8-clear-pin')?.addEventListener('click', () => { onSetWaypoint(null); refreshMapPanelInPlace(); });
      for (const qb of bodyEl.querySelectorAll('[data-track-quest]')) qb.addEventListener('click', () => { v12Handlers.onTrackQuest?.(qb.dataset.trackQuest); refreshMapPanelInPlace(); });
      for (const b of bodyEl.querySelectorAll('[data-bell-id]')) b.addEventListener('click', () => { onFastTravel(b.dataset.bellId); close(); });
    } else if (activeTab === 'suit') {
      const subBar = `<div class="ir-v16-subbar"><button class="ir-v8-pill" data-suitsub="skills" data-active="${suitSub === 'skills'}" type="button">SKILL MATRIX</button><button class="ir-v8-pill" data-suitsub="hangar" data-active="${suitSub === 'hangar'}" type="button">CHASSIS &amp; PRESSURE</button></div>`;
      if (suitSub === 'skills') {
        bodyEl.innerHTML = `<div class="ir-v8-map-left" style="flex:1;min-height:0;">${subBar}<div style="flex:1;min-height:0;">${buildV16SkillGraphHtml(snap)}</div></div>`;
        bindV16SkillGraphEvents(bodyEl, v12Handlers, getSnapshot);
      } else {
        bodyEl.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px;width:100%;min-height:0;">${subBar}${buildV12HangarHtml(snap)}</div>`;
        const pane = bodyEl.querySelector('.ir-v8-hangar-pane');
        if (pane && prevScroll) pane.scrollTop = prevScroll;
        bindV12HangarEvents(bodyEl, { ...v12Handlers, onSelectFrame, onEquipWeapon, onSelectLivery, onUpgradeSuit, rerender: renderBody });
      }
      for (const sb of bodyEl.querySelectorAll('[data-suitsub]')) sb.addEventListener('click', () => { onTabAudio(); suitSub = sb.dataset.suitsub; syncDeckAttrs(); renderBody(); });
    } else if (activeTab === 'craft') {
      bodyEl.innerHTML = buildV16CraftHtml(snap);
      bindV16CraftEvents(bodyEl, { ...v12Handlers, onEquipWeapon, onPurchaseSink, rerender: renderBody });
    } else if (activeTab === 'logbook') {
      bodyEl.innerHTML = buildV16LogbookHtml(snap, { subTab: logSub, searchQuery: journalSearch, activeLogKey });
      bindV16LogbookEvents(bodyEl, {
        ...v12Handlers, rerender: renderBody,
        onChangeLogSub: (s) => { logSub = s; renderBody(); },
        onPlayAudioLog: (k, meta) => { activeLogKey = activeLogKey === k ? null : k; onPlayAudioLog(k, meta); refreshLogsInPlace(journalSearch); },
        onSearchChange: refreshLogsInPlace,
      });
    } else if (activeTab === 'system') {
      bodyEl.innerHTML = buildV16SystemHtml(snap);
      bindV16SystemEvents(bodyEl, {
        ...v12Handlers, onSetWorldTier, rerender: renderBody,
        onAscendWorldTier: () => onSetWorldTier(advanceWorldTier(Number(snap.worldTier || v8.worldTier || 1), Boolean(v8.campaignCompleted))),
        onStartOperation: (id) => { close(); onStartOperation(id); },
        onStartTraining: () => { close(); onStartTraining(); },
        onStartEndlessRift: () => { close(); v12Handlers.onStartEndlessRift?.(); },
        onStopEndlessRift: () => { close(); v12Handlers.onStopEndlessRift?.(); },
        onTriggerWorldEvent: () => { close(); v12Handlers.onTriggerWorldEvent?.(); },
        onSysAction: (act) => {
          if (act === 'options') { close(); onOpenLegacyScreen('OPTIONS'); }
          else if (act === 'online') { close(); onOpenLegacyScreen('ONLINE'); }
          else if (act === 'drydock') { onFastTravel('dry_dock_hub'); close(); }
        },
      });
    }
  }

  function open(tab = 'map') {
    if (tab === 'mp') { close(); onOpenLegacyScreen('ONLINE'); return; }
    if (tab === 'settings') { close(); onOpenLegacyScreen('OPTIONS'); return; }
    opened = true;
    const [nextTab, nextSub] = resolveTabAlias(tab);
    activeTab = nextTab; suitSub = nextSub;
    el.dataset.open = 'true';
    document.body.dataset.v8DeckOpen = 'true';
    syncDeckAttrs();
    renderBody();
    focusStack.push('v8_deck', el, close);
  }

  function close() {
    if (!opened) return;
    opened = false;
    mapCtrl.unmount();
    el.dataset.open = 'false';
    document.body.dataset.v8DeckOpen = 'false';
    document.body.dataset.v8DeckTab = '';
    focusStack.pop('v8_deck');
    onClose();
  }

  return {
    open, close,
    toggle(tab = 'map') {
      const [tTab, tSub] = resolveTabAlias(tab);
      const same = opened && activeTab === tTab && (tTab !== 'suit' || suitSub === tSub);
      if (same) close(); else open(tab);
    },
    isOpen: () => opened,
    getTab: effectiveTabKey,
    refresh: renderBody,
    destroy() { mapCtrl.destroy(); focusStack.pop('v8_deck'); focusStack.detach(); el.remove(); },
  };
}
