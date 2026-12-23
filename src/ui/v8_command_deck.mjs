// Ironreef v8.0: Full-Screen Tabbed Command Deck Overlay (Plates 05 & 06).
// Hosts MAP (Bathymetric Sonar Map + Fast-Travel), JOURNAL (Story + Dossiers + Audio Logs),
// HANGAR (Swappable Primary/Ordnance Loadouts + Depth Hull Rating + Frame Stats),
// and quick launchers for CO-OP & 2V2 and SETTINGS. 210ms open / 140ms close interruptible transitions.

import { V8_DIVE_BELLS, V8_STORY_MISSIONS } from '../sim/v8_open_world_campaign.mjs';
import { MECH_LIVERIES } from '../sim/constants.mjs';
import { V8_ORDNANCE_WEAPONS, V8_PRIMARY_WEAPONS } from '../sim/v8_weapon_ballistics.mjs';
import { HARD_SINKS, WORLD_TIERS, advanceWorldTier, getHardSinkCost } from '../sim/v10_economy_and_endgame.mjs';
import { createV8BathymetricMap } from './v8_bathymetric_map.mjs';
import { bindV8JournalAudioButtons, buildV8AudioLogsListHtml, buildV8JournalHtml } from './v8_story_journal.mjs';
import { ModalFocusStack } from './v10_focus_and_gamepad_nav.mjs';

export const V8_DECK_STYLE_ID = 'ironreef-v8-deck-styles';

const DECK_CSS = `
.ir-v8-deck { position:fixed; top:0; bottom:0; left:50%; transform:translateX(-50%); width:min(100vw,calc(100vh * 16 / 9)); z-index:82; display:none; flex-direction:column; background:rgba(4,11,22,0.92); backdrop-filter:blur(12px); color:#F2EFE9; font-family:'Chakra Petch',system-ui,sans-serif; opacity:0; transition:opacity 180ms cubic-bezier(0.22,1,0.36,1); }
.ir-v8-deck[data-open="true"] { display:flex; opacity:1; }
.ir-v8-deck[data-tab="hangar"] { background:linear-gradient(90deg,rgba(4,11,22,0.82) 0%,rgba(4,11,22,0.62) 40%,rgba(4,11,22,0.0) 64%,rgba(4,11,22,0.0) 100%); backdrop-filter:none; pointer-events:none; }
.ir-v8-deck[data-tab="hangar"] .ir-v8-deck-top,.ir-v8-deck[data-tab="hangar"] .ir-v8-hangar-pane { pointer-events:auto; }
.ir-v8-deck-top { display:flex; align-items:center; justify-content:space-between; gap:16px; padding:14px 28px; border-bottom:1px solid rgba(34,211,238,0.28); background:rgba(6,14,26,0.94); }
.ir-v8-tabs { display:flex; gap:8px; }
.ir-v8-tab { padding:8px 18px; background:transparent; border:1px solid rgba(148,163,184,0.34); color:#CBD5E1; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.10em; cursor:pointer; clip-path:polygon(8px 0%,100% 0%,calc(100% - 8px) 100%,0% 100%); transition:all 140ms ease; }
.ir-v8-tab[data-active="true"] { border-color:#F59E0B; color:#FDE68A; background:rgba(245,158,11,0.16); box-shadow:0 0 14px rgba(245,158,11,0.22); }
.ir-v8-close { padding:7px 14px; background:rgba(15,23,42,0.88); border:1px solid rgba(34,211,238,0.48); color:#67E8F9; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.09em; cursor:pointer; }
.ir-v8-deck-body { flex:1; display:flex; min-height:0; padding:18px 28px; gap:20px; overflow:hidden; }
.ir-v8-map-left { flex:1.7; display:flex; flex-direction:column; gap:10px; min-width:0; }
.ir-v8-map-canvas-wrap { flex:1; min-height:320px; position:relative; }
.ir-v8-bell-bar { display:flex; gap:8px; flex-wrap:wrap; }
.ir-v8-bell-btn { padding:7px 12px; background:rgba(8,20,36,0.92); border:1px solid rgba(245,158,11,0.55); color:#FDE68A; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.05em; cursor:pointer; }
.ir-v8-bell-btn:disabled { border-color:rgba(148,163,184,0.45); color:#CBD5E1; cursor:not-allowed; }
.ir-v8-map-right { flex:1; overflow-y:auto; max-width:420px; display:flex; flex-direction:column; gap:10px; }
.ir-v8-journal-wrap { display:flex; flex-direction:column; gap:12px; width:100%; overflow-y:auto; }
.ir-v8-j-card { background:rgba(8,17,30,0.90); border:1px solid rgba(34,211,238,0.28); border-left:3px solid #22D3EE; padding:11px 13px; }
.ir-v8-j-active { border-left-color:#F59E0B; }
.ir-v8-j-eyebrow { font-family:'Orbitron',sans-serif; font-size:12px; letter-spacing:0.10em; color:#FDE68A; }
.ir-v8-j-title { font-family:'Orbitron',sans-serif; font-size:15px; font-weight:800; color:#F8FAFC; margin:2px 0 6px; }
.ir-v8-j-sum { font-size:12.5px; line-height:1.42; color:#E2E8F0; margin:0 0 8px; }
.ir-v8-j-sub { font-family:'Orbitron',sans-serif; font-size:12px; letter-spacing:0.10em; color:#67E8F9; margin-bottom:8px; }
.ir-v8-steps { display:flex; flex-direction:column; gap:5px; }
.ir-v8-step { display:flex; align-items:center; gap:8px; font-size:12.5px; color:#E2E8F0; }
.ir-v8-step[data-state="done"] { color:#5EEAD4; text-decoration:line-through; opacity:0.8; }
.ir-v8-step-dot { width:8px; height:8px; border-radius:50%; background:#94A3B8; flex-shrink:0; }
.ir-v8-step[data-state="now"] .ir-v8-step-dot { background:#F59E0B; box-shadow:0 0 8px #F59E0B; }
.ir-v8-step[data-state="done"] .ir-v8-step-dot { background:#22D3EE; }
.ir-v8-dossier-row { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.ir-v8-dossier { background:rgba(4,10,20,0.88); border:1px solid rgba(34,211,238,0.30); padding:6px; text-align:center; }
.ir-v8-dossier-img { width:100%; aspect-ratio:1/1; object-fit:cover; border-radius:2px; background:#0B1826; }
.ir-v8-dossier-name { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; margin-top:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.ir-v8-dossier-role { font-size:12px; color:#CBD5E1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.ir-v8-logs-list { display:flex; flex-direction:column; gap:6px; }
.ir-v8-log-btn { display:flex; align-items:center; gap:8px; width:100%; text-align:left; background:rgba(6,14,26,0.88); border:1px solid rgba(34,211,238,0.28); padding:7px 9px; color:#E2E8F0; cursor:pointer; min-width:0; }
.ir-v8-log-btn:hover { border-color:#22D3EE; background:rgba(34,211,238,0.12); }
.ir-v8-log-play { color:#22D3EE; font-size:12px; flex-shrink:0; }
.ir-v8-log-meta { display:flex; flex-direction:column; font-size:12px; line-height:1.25; min-width:0; flex:1; }
.ir-v8-log-title { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:block; }
.ir-v8-log-meta small { color:#CBD5E1; font-size:12px; }
.ir-v8-hangar-pane { width:min(540px,46%); display:flex; flex-direction:column; gap:10px; overflow-y:auto; padding-right:8px; }
.ir-v8-frame-row { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.ir-v8-pill { padding:9px; background:rgba(8,18,32,0.90); border:1px solid rgba(34,211,238,0.34); color:#CBD5E1; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; cursor:pointer; text-align:center; }
.ir-v8-pill[data-active="true"] { border-color:#F59E0B; color:#FDE68A; background:rgba(245,158,11,0.18); }
.ir-v8-weap-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.ir-v8-weap-card { position:relative; background:rgba(8,18,32,0.92); border:1px solid rgba(148,163,184,0.34); padding:14px 9px 9px; cursor:pointer; text-align:left; color:#E2E8F0; display:flex; flex-direction:column; gap:5px; }
.ir-v8-weap-card[data-equipped="true"] { border-color:#F59E0B; background:rgba(245,158,11,0.16); box-shadow:0 0 12px rgba(245,158,11,0.18); }
.ir-v8-eq-badge { display:none; position:absolute; top:0; left:0; padding:1px 6px; background:#F59E0B; color:#09111E; font-family:'Orbitron',sans-serif; font-size:11px; font-weight:900; letter-spacing:0.06em; }
.ir-v8-weap-card[data-equipped="true"] .ir-v8-eq-badge { display:inline-block; }
.ir-v8-weap-ico { color:#67E8F9; height:22px; display:flex; align-items:center; }
.ir-v8-weap-card[data-equipped="true"] .ir-v8-weap-ico { color:#FDE68A; }
.ir-v8-weap-card strong { font-family:'Orbitron',sans-serif; font-size:12px; letter-spacing:0.03em; color:#F8FAFC; }
.ir-v8-weap-card small { font-size:12px; line-height:1.25; color:#CBD5E1; }
.ir-v8-livery-row { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
.ir-v8-livery-btn { display:flex; align-items:center; gap:7px; padding:6px 8px; background:rgba(6,14,26,0.9); border:1px solid rgba(148,163,184,0.34); color:#E2E8F0; font-family:'Orbitron',sans-serif; font-size:11.5px; font-weight:700; cursor:pointer; }
.ir-v8-livery-btn[data-active="true"] { border-color:#F59E0B; color:#FDE68A; background:rgba(245,158,11,0.16); }
.ir-v8-liv-dot { width:16px; height:16px; border-radius:2px; border:1px solid rgba(255,255,255,0.45); flex-shrink:0; }
.ir-v8-stat-row { display:flex; align-items:center; gap:10px; font-size:12px; font-variant-numeric:tabular-nums; margin-bottom:4px; }
.ir-v8-stat-lbl { width:112px; color:#CBD5E1; font-family:'Orbitron',sans-serif; font-size:12px; }
.ir-v8-stat-track { flex:1; height:8px; background:repeating-linear-gradient(90deg,rgba(15,23,42,0.95) 0 18px,rgba(4,10,18,1) 18px 20px); border:1px solid rgba(34,211,238,0.32); }
.ir-v8-stat-fill { height:100%; background:repeating-linear-gradient(90deg,#22D3EE 0 18px,transparent 18px 20px); }
.ir-v8-depth-tiers { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.ir-v8-depth-chip { text-align:center; padding:8px 4px; border:1px solid rgba(148,163,184,0.34); font-family:'Orbitron',sans-serif; font-size:12px; color:#CBD5E1; }
.ir-v8-depth-chip[data-active="true"] { border-color:#F59E0B; color:#FDE68A; background:rgba(245,158,11,0.16); }
.ir-v8-role-card { background:rgba(6,14,26,0.90); border:1px solid rgba(34,211,238,0.28); padding:10px 13px; margin-top:auto; }
.ir-v8-role-meta { display:grid; grid-template-columns:repeat(2,1fr); gap:6px; font-size:12px; color:#CBD5E1; font-variant-numeric:tabular-nums; }
.ir-v8-orbit-hint { position:fixed; bottom:18px; right:32px; padding:4px 12px; background:rgba(4,12,24,0.72); border:1px solid rgba(34,211,238,0.32); color:#CBD5E1; font-family:'Orbitron',sans-serif; font-size:12px; letter-spacing:0.10em; pointer-events:none; display:none; }
.ir-v8-deck[data-open="true"][data-tab="hangar"] .ir-v8-orbit-hint { display:block; }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V8_DECK_STYLE_ID);
  if (!s) {
    s = document.createElement('style');
    s.id = V8_DECK_STYLE_ID;
    document.head.appendChild(s);
  }
  s.textContent = DECK_CSS;
}

export function createV8CommandDeck({
  mountEl = null,
  getSnapshot = () => ({}),
  onSelectFrame = () => {},
  onSelectLivery = () => {},
  onEquipWeapon = () => {},
  onFastTravel = () => {},
  onSetWaypoint = () => {},
  onPlayAudioLog = () => {},
  onOpenLegacyScreen = () => {},
  onStartOperation = () => {},
  onStartTraining = () => {},
  onPurchaseSink = () => {},
  onSetWorldTier = () => {},
  onClose = () => {},
  onTabAudio = () => {},
} = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return { open: () => {}, close: () => {}, toggle: () => {}, isOpen: () => false, getTab: () => 'map', destroy: () => {} };
  }
  injectStyle();

  let opened = false;
  let activeTab = 'map';
  let journalSearch = '';
  let activeLogKey = null;
  const focusStack = new ModalFocusStack();
  const mapCtrl = createV8BathymetricMap({
    onSelectFastTravel: (bellId) => { onFastTravel(bellId); close(); },
    onSetCustomWaypoint: (wp) => { onSetWaypoint(wp); renderBody(); },
  });

  const el = document.createElement('div');
  el.className = 'ir-v8-deck';
  el.id = 'ir-v8-command-deck';
  el.dataset.open = 'false';
  el.dataset.tab = 'map';
  el.innerHTML = `
    <div class="ir-v8-deck-top">
      <div class="ir-v8-tabs" role="tablist" aria-label="Command Deck Tabs">
        <button class="ir-v8-tab" role="tab" data-v8tab="map" type="button">MAP</button>
        <button class="ir-v8-tab" role="tab" data-v8tab="journal" type="button">JOURNAL</button>
        <button class="ir-v8-tab" role="tab" data-v8tab="hangar" type="button">HANGAR</button>
        <button class="ir-v8-tab" role="tab" data-v8tab="ops" type="button">OPS</button>
        <button class="ir-v8-tab" role="tab" data-v8tab="mp" type="button">CO-OP &amp; 2V2</button>
        <button class="ir-v8-tab" role="tab" data-v8tab="settings" type="button">SETTINGS</button>
      </div>
      <button class="ir-v8-close" id="ir-v8-deck-close" type="button">CLOSE &nbsp;<span style="border:1px solid rgba(103,232,249,0.55);padding:1px 6px;border-radius:2px;font-size:11px;">ESC</span></button>
    </div>
    <div class="ir-v8-deck-body" id="ir-v8-deck-body"></div>
    <div class="ir-v8-orbit-hint" aria-hidden="true">DRAG TO ORBIT MECH</div>
  `;
  mountEl.appendChild(el);

  const bodyEl = el.querySelector('#ir-v8-deck-body');
  const tabBtns = Array.from(el.querySelectorAll('[data-v8tab]'));
  el.querySelector('#ir-v8-deck-close')?.addEventListener('click', () => close());

  for (const b of tabBtns) {
    b.addEventListener('click', () => {
      const next = b.dataset.v8tab;
      onTabAudio();
      if (next === 'mp') { close(); onOpenLegacyScreen('ONLINE'); return; }
      if (next === 'settings') { close(); onOpenLegacyScreen('OPTIONS'); return; }
      activeTab = next;
      el.dataset.tab = next;
      syncTabButtons();
      renderBody();
    });
  }

  function syncTabButtons() {
    for (const b of tabBtns) b.dataset.active = String(b.dataset.v8tab === activeTab);
  }

  function refreshJournalLogsInPlace(q) {
    journalSearch = q;
    const listEl = bodyEl.querySelector('.ir-v8-logs-list');
    const countEl = bodyEl.querySelector('[data-journal-log-count]');
    const bundle = buildV8AudioLogsListHtml({ v8Campaign: getSnapshot()?.v8Campaign || {}, searchQuery: journalSearch, activeLogKey });
    if (countEl) countEl.textContent = `${bundle.matchedCount}/${bundle.totalCount}`;
    if (listEl) {
      listEl.innerHTML = bundle.html;
      bindV8JournalAudioButtons(listEl, (k, meta) => { activeLogKey = activeLogKey === k ? null : k; onPlayAudioLog(k, meta); refreshJournalLogsInPlace(journalSearch); });
    }
  }

  function renderBody() {
    const snap = getSnapshot() || {};
    const v8 = snap.v8Campaign || {};
    const unlockedBells = new Set(v8.unlockedDiveBellIds || ['dry_dock_hub']);
    if (activeTab === 'map') {
      const bellsHtml = Object.values(V8_DIVE_BELLS).map((bl) => {
        const ok = unlockedBells.has(bl.id);
        return `<button class="ir-v8-bell-btn" data-bell-id="${bl.id}" ${ok ? '' : 'disabled'} type="button">${ok ? 'TRAVEL: ' : 'LOCKED: '}${bl.label}</button>`;
      }).join('');
      bodyEl.innerHTML = `
        <div class="ir-v8-map-left">
          <div class="ir-v8-map-canvas-wrap" id="ir-v8-map-slot"></div>
          <div class="ir-v8-bell-bar">${bellsHtml}</div>
        </div>
        <div class="ir-v8-map-right">${buildV8JournalHtml({ v8Campaign: v8, searchQuery: journalSearch, activeLogKey })}</div>
      `;
      mapCtrl.mount(bodyEl.querySelector('#ir-v8-map-slot'));
      mapCtrl.render(snap);
      for (const b of bodyEl.querySelectorAll('[data-bell-id]')) {
        b.addEventListener('click', () => { onFastTravel(b.dataset.bellId); close(); });
      }
      bindV8JournalAudioButtons(bodyEl, (k, meta) => { activeLogKey = activeLogKey === k ? null : k; onPlayAudioLog(k, meta); refreshJournalLogsInPlace(journalSearch); }, refreshJournalLogsInPlace);
    } else if (activeTab === 'journal') {
      const listHtml = V8_STORY_MISSIONS.map((m, idx) => {
        const done = (v8.completedMissionIds || []).includes(m.id);
        const now = idx === (v8.activeMissionIndex || 0) && !done;
        return `<div class="ir-v8-j-card" style="border-inline-start-color:${done ? '#22D3EE' : now ? '#F59E0B' : '#334155'}">
          <div class="ir-v8-j-eyebrow">${m.act} · ${m.code} · ${done ? 'COMPLETE' : now ? 'ACTIVE' : 'PENDING'}</div>
          <div class="ir-v8-j-title">${m.title}</div>
          <p class="ir-v8-j-sum">${m.summary}</p>
        </div>`;
      }).join('');
      bodyEl.innerHTML = `<div class="ir-v8-map-left" style="overflow-y:auto;">${listHtml}</div><div class="ir-v8-map-right">${buildV8JournalHtml({ v8Campaign: v8, searchQuery: journalSearch, activeLogKey })}</div>`;
      bindV8JournalAudioButtons(bodyEl, (k, meta) => { activeLogKey = activeLogKey === k ? null : k; onPlayAudioLog(k, meta); refreshJournalLogsInPlace(journalSearch); }, refreshJournalLogsInPlace);
    } else if (activeTab === 'ops') {
      const ops = [
        ['op_1_sunlit_shelf', 'OP 01 · REEF RECLAMATION', 'Guided Sunlit Shelf raid & Cartel Interceptor'],
        ['op_2_dreadnought_purge', 'OP 02 · GRAVEYARD PURGE', 'Minefield clear & AEGIS KRAKEN-CORE'],
        ['op_3_charybdis_abyss', 'OP 03 · PROJECT CHARYBDIS', 'Basalt descent & Trench Leviathan'],
        ['op_4_apex_boss_raid', 'OP 04 · 4P APEX RAID', 'Dual-boss Kraken + Charybdis gauntlet'],
        ['endless_abyss', 'ENDLESS ABYSS', 'Escalating push-your-luck survival loop'],
      ];
      const curTier = Math.max(1, Number(snap.worldTier || v8.worldTier || 1));
      const profForCost = snap.profile || { sinkInventory: v8.sinkInventory || {} };
      const inv = profForCost.sinkInventory || {};
      const ownMap = { REPAIR_KIT_PACK: [inv.repairKits || 0, 6], RELIC_PURIFICATION_INSURANCE: [inv.relicInsurance || 0, 3], AUGMENT_REROLL_TOKEN: [inv.rerollTokens || 0, 9], WEAPON_OVERCLOCK_TIER: [inv.overclockTier || 0, 3], PRESTIGE_RANK_RESET: [inv.prestigeRank || 0, 10] };
      const bank = Number(v8.salvage || profForCost.salvageBank || 0);
      const sinksHtml = Object.values(HARD_SINKS).map((sk) => {
        const dynCost = getHardSinkCost(profForCost, sk.id);
        const [owned, maxCap] = ownMap[sk.id] || [0, 99];
        const disabled = owned >= maxCap || bank < dynCost;
        return `<button class="ir-v8-bell-btn" data-sink-id="${sk.id}" ${disabled ? 'disabled' : ''} type="button" style="text-align:start;width:100%;margin-bottom:6px;">${sk.label} (${owned}/${maxCap}) · ${owned >= maxCap ? 'MAX' : `${dynCost} CR`}</button>`;
      }).join('');
      const wtHtml = WORLD_TIERS.map((wt) => `<button class="ir-v8-pill" data-wt="${wt.tier}" data-active="${curTier === wt.tier}" ${(wt.unlockRequiresCampaign && !v8.campaignCompleted) ? 'disabled' : ''} type="button">${wt.label}</button>`).join('');
      const canAscend = Boolean(v8.campaignCompleted && curTier < WORLD_TIERS.length);
      bodyEl.innerHTML = `<div class="ir-v8-map-left" style="overflow-y:auto;">
        <div class="ir-v8-j-card"><div class="ir-v8-j-sub">EXPEDITION OPERATIONS &amp; TRAINING</div>
          ${ops.map(([id, title, desc]) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid rgba(148,163,184,0.18);"><div><strong style="color:#F8FAFC;">${title}</strong><div style="font-size:12px;color:#CBD5E1;">${desc}</div></div><button class="ir-v8-bell-btn" data-op-id="${id}" type="button">DEPLOY</button></div>`).join('')}
          <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;"><div><strong style="color:#67E8F9;">DROP PROLOGUE &amp; TRAINING</strong><div style="font-size:12px;color:#CBD5E1;">90s guided dive-bell controls tutorial</div></div><button class="ir-v8-bell-btn" data-start-training="true" type="button">TRAIN</button></div>
        </div></div>
        <div class="ir-v8-map-right">
          <div class="ir-v8-j-card"><div class="ir-v8-j-sub">ABYSSAL ASCENSION · SALVAGE ${bank} CR</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">${wtHtml}</div><button class="ir-v8-bell-btn" data-wt-ascend="true" ${canAscend ? '' : 'disabled'} type="button" style="width:100%;margin-top:8px;">${canAscend ? 'ASCEND WORLD TIER' : 'CAMPAIGN REQUIRED TO ASCEND'}</button></div>
          <div class="ir-v8-j-card"><div class="ir-v8-j-sub">HARD SALVAGE SINKS</div>${sinksHtml}</div>
        </div>`;
      for (const b of bodyEl.querySelectorAll('[data-op-id]')) b.addEventListener('click', () => { close(); onStartOperation(b.dataset.opId); });
      bodyEl.querySelector('[data-start-training]')?.addEventListener('click', () => { close(); onStartTraining(); });
      for (const b of bodyEl.querySelectorAll('[data-wt]')) b.addEventListener('click', () => { onSetWorldTier(Number(b.dataset.wt)); renderBody(); });
      bodyEl.querySelector('[data-wt-ascend]')?.addEventListener('click', () => { onSetWorldTier(advanceWorldTier(curTier, Boolean(v8.campaignCompleted))); renderBody(); });
      for (const b of bodyEl.querySelectorAll('[data-sink-id]')) b.addEventListener('click', () => { onPurchaseSink(b.dataset.sinkId); renderBody(); });
    } else if (activeTab === 'hangar') {
      const frameId = snap.selectedFrameId || 'breaker';
      const eq = snap.equippedWeapons || { primary: 'twin_autocannon', ordnance: 'acoustic_torpedo' };
      const pWeap = V8_PRIMARY_WEAPONS[eq.primary] || V8_PRIMARY_WEAPONS.twin_autocannon;
      const oWeap = V8_ORDNANCE_WEAPONS[eq.ordnance] || V8_ORDNANCE_WEAPONS.acoustic_torpedo;
      const rated = (snap.baseRatedDepthM || 150) + (v8.ratedDepthBonusM || 0);
      const ico = (id) => id === 'thermal_plasma_lance' ? '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 8h24l8-3-8-3H2v6z"/><path d="M6 12h16"/></svg>' : id === 'rail_flechette' ? '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 8h32M4 5h16M4 11h16"/><circle cx="32" cy="8" r="2"/></svg>' : id === 'acoustic_torpedo' ? '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h20l8 3-8 3H4V5z"/><path d="M2 3l3 2M2 13l3-2"/></svg>' : id === 'depth_charge_mortar' ? '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><rect x="10" y="3" width="16" height="10" rx="2"/><path d="M6 8h4M26 8h4M15 3v10M21 3v10"/></svg>' : id === 'emp_shock_mine' ? '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="8" r="5"/><path d="M18 1v2M18 13v2M11 8h-3M28 8h-3M13 3l2 2M21 11l2 2M13 13l2-2M21 5l2-2"/></svg>' : '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="16" height="8"/><path d="M18 6h14M18 10h14"/></svg>';
      const roleMap = { breaker: ['ASSAULT BREAKER', 'Balanced harpoon brawler · Dual-dart rapid cooling'], goliath: ['AEGIS GOLIATH', 'Heavy siege juggernaut · Reinforced thermal bulwark'], specter: ['SPECTER RECON', 'High-agility interceptor · Extended slingshot & lock'] };
      const [roleTitle, roleDesc] = roleMap[frameId] || roleMap.breaker;
      bodyEl.innerHTML = `
        <div class="ir-v8-hangar-pane">
          <div class="ir-v8-frame-row">
            ${['breaker', 'goliath', 'specter'].map((fid) => `<button class="ir-v8-pill" data-frame="${fid}" data-active="${frameId === fid}" type="button">${fid.toUpperCase()}</button>`).join('')}
          </div>
          <div class="ir-v8-j-card">
            <div class="ir-v8-j-sub">PRIMARY ARM</div>
            <div class="ir-v8-weap-grid">
              ${Object.values(V8_PRIMARY_WEAPONS).map((w) => `<button class="ir-v8-weap-card" data-slot="primary" data-wid="${w.id}" data-equipped="${eq.primary === w.id}" type="button"><span class="ir-v8-eq-badge">EQUIPPED</span><div class="ir-v8-weap-ico">${ico(w.id)}</div><strong>${w.label}</strong><small>${w.shortDesc}</small></button>`).join('')}
            </div>
          </div>
          <div class="ir-v8-j-card">
            <div class="ir-v8-j-sub">ORDNANCE POD</div>
            <div class="ir-v8-weap-grid">
              ${Object.values(V8_ORDNANCE_WEAPONS).map((w) => `<button class="ir-v8-weap-card" data-slot="ordnance" data-wid="${w.id}" data-equipped="${eq.ordnance === w.id}" type="button"><span class="ir-v8-eq-badge">EQUIPPED</span><div class="ir-v8-weap-ico">${ico(w.id)}</div><strong>${w.label}</strong><small>${w.shortDesc}</small></button>`).join('')}
            </div>
          </div>
          <div class="ir-v8-j-card">
            <div class="ir-v8-j-sub">CHASSIS LIVERY</div>
            <div class="ir-v8-livery-row">
              ${Object.values(MECH_LIVERIES).slice(0, 6).map((lv) => `<button class="ir-v8-livery-btn" data-livery="${lv.id}" data-active="${(snap.selectedLiveryId || 'pelagic_standard') === lv.id}" type="button"><span class="ir-v8-liv-dot" style="background:linear-gradient(135deg,${lv.swatchHex || '#64748b'} 50%,${lv.accentHex || '#22d3ee'} 50%);"></span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${lv.label.toUpperCase()}</span></button>`).join('')}
            </div>
          </div>
          <div class="ir-v8-j-card">
            <div class="ir-v8-j-sub">EXPEDITION HULL RATING · ${rated}M</div>
            <div class="ir-v8-depth-tiers">
              <div class="ir-v8-depth-chip" data-active="${rated >= 150}">150M SHELF</div>
              <div class="ir-v8-depth-chip" data-active="${rated >= 280}">280M WRECK</div>
              <div class="ir-v8-depth-chip" data-active="${rated >= 460}">460M HADAL</div>
            </div>
          </div>
          <div class="ir-v8-j-card">
            ${[['DAMAGE', pWeap.stats.damage], ['HEAT COOL', pWeap.stats.cooling], ['STAGGER', pWeap.stats.stagger], ['BLAST', oWeap.stats.blast]].map(([k, val]) => `<div class="ir-v8-stat-row"><span class="ir-v8-stat-lbl">${k}</span><div class="ir-v8-stat-track"><div class="ir-v8-stat-fill" style="width:${val}%"></div></div><span>${val}%</span></div>`).join('')}
          </div>
          <div class="ir-v8-role-card">
            <div class="ir-v8-j-sub" style="margin-bottom:4px;">${roleTitle}</div>
            <div style="font-size:12px;color:#E2E8F0;margin-bottom:8px;">${roleDesc}</div>
            <div class="ir-v8-role-meta">
              <span>SALVAGE: ${(v8.salvage || 0)} CR</span>
              <span>POIS: ${(v8.discoveredPoiIds || ['poi_dry_dock']).length}/13</span>
              <span>MISSIONS: ${(v8.completedMissionIds || []).length}/6</span>
              <span>BELLS: ${(v8.unlockedDiveBellIds || ['dry_dock_hub']).length}/4</span>
            </div>
          </div>
        </div>
      `;
      for (const b of bodyEl.querySelectorAll('[data-frame]')) {
        b.addEventListener('click', () => { onSelectFrame(b.dataset.frame); renderBody(); });
      }
      for (const b of bodyEl.querySelectorAll('[data-wid]')) {
        b.addEventListener('click', () => { onEquipWeapon(b.dataset.slot, b.dataset.wid); renderBody(); });
      }
      for (const b of bodyEl.querySelectorAll('[data-livery]')) {
        b.addEventListener('click', () => { onSelectLivery(b.dataset.livery); renderBody(); });
      }
    }
  }

  function open(tab = 'map') {
    opened = true;
    activeTab = tab === 'hangar' || tab === 'journal' || tab === 'ops' ? tab : 'map';
    el.dataset.open = 'true';
    el.dataset.tab = activeTab;
    syncTabButtons();
    renderBody();
    focusStack.push('v8_deck', el, close);
  }

  function close() {
    if (!opened) return;
    opened = false;
    el.dataset.open = 'false';
    focusStack.pop('v8_deck');
    onClose();
  }

  return {
    open,
    close,
    toggle(tab = 'map') { if (opened && activeTab === tab) close(); else open(tab); },
    isOpen: () => opened,
    getTab: () => activeTab,
    refresh: renderBody,
    destroy() { focusStack.pop('v8_deck'); focusStack.detach(); el.remove(); },
  };
}
