// Ironreef v10.0: Story Journal, Character Dossiers, Full Replayable Audio Logs (no slice cap),
// Inline Searchable Transcripts, 16-Entry Black-Box Codex, Daily Bounties & 24 Achievements.

import { BLACK_BOX_CODEX } from '../sim/constants.mjs';
import { V8_CHARACTERS, V8_STORY_MISSIONS, V8_WORLD_POIS } from '../sim/v8_open_world_campaign.mjs';
import { V13_ALL_CHARACTERS, V13_ALL_POIS } from '../sim/v13_campaign_catalog.mjs';
import { V15_EXPANSION_LOGS } from '../sim/v15_story_codex_and_epilogue.mjs';
import { IRONREEF_ACHIEVEMENTS, generateDailyBountyDirectives } from '../sim/v5_synergies_and_progression.mjs';
import { buildAudioWaveformSvg } from './v9_hud_and_map_polish.mjs';
import { buildV12SideQuestsHtml } from './v12_map_enhancements.mjs';

const STEP_LOG_TITLES = Object.freeze({
  m1_s1_sonar: 'Shelf Sonar Sweep', m1_s2_solis: 'Solis Relay Intercept',
  m2_s1_kelp: 'Kelp Cable Recon', m2_s2_drones: 'Cartel Jammer Black-Box',
  m2_s3_elite: 'Vanguard Kill Confirmed', m3_s1_bow: 'Carrier IX Bow Log',
  m3_s2_biolab: 'Bio-Lab Bulkhead Seal', m4_s1_bay: 'Reactor Door Breach',
  m4_s2_kraken: 'KRAKEN-CORE Offline', m5_s1_abyss4: 'Station Abyss-4 Dossier',
  m5_s2_oasis: 'Midnight Sanctum Survey', m6_s1_caldera: 'Abyssal Throne Comms',
  m6_s2_boss: 'Leviathan Signal Zero',
});

const KNOWN_VO_DURATIONS = Object.freeze({ v8_m1_intro: 10.7 });

function estimateAudioDuration(voKey, text) {
  const known = KNOWN_VO_DURATIONS[voKey];
  if (known) return known;
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(3.5, Math.round((words / 2.55) * 10) / 10);
}

function fmtSec(sec) {
  const s = Math.max(1, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildV8AudioLogsListHtml({ v8Campaign = {}, searchQuery = '', activeLogKey = null } = {}) {
  const logSet = new Set(v8Campaign.unlockedAudioLogIds || ['v8_poi_dock']);
  const q = String(searchQuery || '').trim().toLowerCase();
  const catalogKeys = new Set();
  const logEntries = [];
  for (const m of V8_STORY_MISSIONS) {
    m.steps.forEach((st, idx) => {
      if (st.voKey) catalogKeys.add(st.voKey);
      if (!logSet.has(st.voKey)) return;
      const ch = V8_CHARACTERS[st.speakerId] || V8_CHARACTERS.vane;
      const dur = estimateAudioDuration(st.voKey, st.dialogueText);
      logEntries.push({ voKey: st.voKey, title: STEP_LOG_TITLES[st.id] || `${m.code} · Relay #0${idx + 1}`, speaker: `${ch.name} · ${fmtSec(dur)}`, rawSpeaker: ch.name, text: st.dialogueText, hex: ch.accentHex });
    });
  }
  for (const p of V8_WORLD_POIS) {
    if (p.voKey) catalogKeys.add(p.voKey);
    if (!logSet.has(p.voKey)) continue;
    const ch = V8_CHARACTERS[p.speakerId] || V8_CHARACTERS.vane;
    const dur = estimateAudioDuration(p.voKey, p.logText);
    logEntries.push({ voKey: p.voKey, title: p.logTitle, speaker: `${ch.name} · ${fmtSec(dur)}`, rawSpeaker: ch.name, text: p.logText, hex: ch.accentHex });
  }
  for (const l of V15_EXPANSION_LOGS) {
    catalogKeys.add(l.id);
    if (!logSet.has(l.id) && (v8Campaign.completedMissionIds?.length || 0) < Math.max(6, l.chapterNum - 1)) continue;
    const ch = V13_ALL_CHARACTERS[l.speakerId] || V8_CHARACTERS.vane;
    logEntries.push({ voKey: l.id, title: `CH ${l.chapterNum} · ${l.title}`, speaker: `${ch.name} · ${fmtSec(l.durationSec)}`, rawSpeaker: ch.name, text: l.text, hex: ch.accentHex });
  }
  const filteredLogs = q
    ? logEntries.filter((l) => l.title.toLowerCase().includes(q) || l.text.toLowerCase().includes(q) || l.speaker.toLowerCase().includes(q))
    : logEntries;
  const html = filteredLogs.slice().reverse().map((l) => {
    const playing = activeLogKey === l.voKey;
    return `<div class="ir-v8-log-entry">
      <button class="ir-v8-log-btn" type="button" data-vo-key="${escapeHtml(l.voKey)}" data-vo-speaker="${escapeHtml(l.rawSpeaker)}" data-vo-text="${escapeHtml(l.text)}" aria-pressed="${playing}" title="${escapeHtml(l.title)}">
        <span class="ir-v8-log-play">${playing ? '&#9632;' : '&#9654;'}</span>
        <span class="ir-v8-log-meta">
          <strong class="ir-v8-log-title" style="color:${l.hex}">${escapeHtml(l.title)}</strong>
          <span style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px;">
            <small>${escapeHtml(l.speaker)}</small>
            ${buildAudioWaveformSvg(l.voKey, l.hex, 92, 13)}
          </span>
        </span>
      </button>
      <p style="font-size:12px;line-height:1.35;color:#CBD5E1;margin:4px 0 6px;padding:0 6px;">${escapeHtml(l.text)}</p>
    </div>`;
  }).join('') || '<div class="ir-v8-j-empty">No matching transmissions logged.</div>';
  return { html, matchedCount: filteredLogs.length, totalCount: catalogKeys.size, unlockedCount: logEntries.length };
}

export function buildV8JournalHtml({
  v8Campaign = {}, v12Quests = {}, completedMissionIds = [], discoveredPoiIds = [], searchQuery = '', activeLogKey = null, compactForMap = false,
} = {}) {
  const mIdx = Math.max(0, Math.min(V8_STORY_MISSIONS.length - 1, Number(v8Campaign.activeMissionIndex) || 0));
  const sIdx = Math.max(0, Number(v8Campaign.activeStepIndex) || 0);
  const doneSet = new Set(completedMissionIds.length ? completedMissionIds : v8Campaign.completedMissionIds || []);
  const discSet = new Set(discoveredPoiIds.length ? discoveredPoiIds : v8Campaign.discoveredPoiIds || ['poi_dry_dock']);
  const codexSet = new Set(v8Campaign.codexUnlocked || []);
  const active = V8_STORY_MISSIONS[mIdx];

  const stepsHtml = active.steps.map((st, idx) => {
    const done = doneSet.has(active.id) || idx < sIdx;
    const isNow = !done && idx === sIdx;
    return `<div class="ir-v8-step" data-state="${done ? 'done' : isNow ? 'now' : 'todo'}"><span class="ir-v8-step-dot"></span><span>${st.label}</span></div>`;
  }).join('');

  const charsHtml = Object.values(V13_ALL_CHARACTERS).map((c) => `
    <div class="ir-v8-dossier">
      <img src="${c.portraitPath}" alt="${c.name}" class="ir-v8-dossier-img" />
      <div class="ir-v8-dossier-name" style="color:${c.accentHex}">${c.name.replace(/^HANDLER |^CAPTAIN |^DR\. |^CHIEF |^DIRECTOR |^SIGNAL GHOST /, '')}</div>
      <div class="ir-v8-dossier-role">${c.callsign}</div>
    </div>`).join('');

  const logsBundle = buildV8AudioLogsListHtml({ v8Campaign, searchQuery, activeLogKey });

  const codexKeys = Object.keys(BLACK_BOX_CODEX);
  const codexHtml = codexKeys.map((cid) => {
    const entry = BLACK_BOX_CODEX[cid];
    const unlocked = codexSet.has(cid);
    return `<div style="padding:5px 7px;border-inline-start:2px solid ${unlocked ? '#22D3EE' : '#334155'};background:rgba(4,10,20,0.68);margin-bottom:4px;font-size:12px;">
      <strong style="color:${unlocked ? '#67E8F9' : '#94A3B8'};">${unlocked ? entry.title : 'ENCRYPTED BLACK-BOX'}</strong>
      <div style="color:${unlocked ? '#CBD5E1' : '#94A3B8'};margin-top:2px;">${unlocked ? entry.text : 'Explore POIs or scan SOS beacons to decrypt.'}</div>
    </div>`;
  }).join('');

  const daySeed = Math.floor(Date.now() / 86400000);
  const bounties = generateDailyBountyDirectives(daySeed, 3);
  const bountiesHtml = bounties.map((b) => `<div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0;border-bottom:1px solid rgba(148,163,184,0.16);">
    <span style="color:#E2E8F0;">${b.label}</span><strong style="color:#FDE68A;">+${b.rewardCr} CR</strong></div>`).join('');

  const career = v8Campaign.careerStats || {};
  const achDone = IRONREEF_ACHIEVEMENTS.filter((a) => { try { return a.check(career, null); } catch (_) { return false; } }).length;

  if (compactForMap) {
    return `
      <div class="ir-v8-journal-wrap">
        <div class="ir-v8-j-card ir-v8-j-active">
          <div class="ir-v8-j-eyebrow">${active.act} · ${active.code}</div>
          <div class="ir-v8-j-title">${active.title}</div>
          <p class="ir-v8-j-sum">${active.summary}</p>
          <div class="ir-v8-steps">${stepsHtml}</div>
        </div>
        ${buildV12SideQuestsHtml(v12Quests, v8Campaign.suitPressureTier || 1)}
      </div>`;
  }

  return `
    <div class="ir-v8-journal-wrap">
      <div class="ir-v8-j-card ir-v8-j-active">
        <div class="ir-v8-j-eyebrow">${active.act} · ${active.code}</div>
        <div class="ir-v8-j-title">${active.title}</div>
        <p class="ir-v8-j-sum">${active.summary}</p>
        <div class="ir-v8-steps">${stepsHtml}</div>
      </div>
      <div class="ir-v8-j-card"><div class="ir-v8-j-sub">CHARACTER DOSSIER</div><div class="ir-v8-dossier-row">${charsHtml}</div></div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">RECOVERED AUDIO LOGS · <span data-journal-log-count>${logsBundle.unlockedCount}/${logsBundle.totalCount}</span> · ${discSet.size}/${V13_ALL_POIS.length} POIS</div>
        <input type="search" data-journal-search="true" value="${escapeHtml(searchQuery)}" placeholder="Filter transcripts..." aria-label="Filter audio log transcripts" style="width:100%;margin-bottom:8px;padding:6px 8px;background:rgba(4,10,20,0.92);border:1px solid rgba(34,211,238,0.34);color:#F8FAFC;font-size:12px;" />
        <div class="ir-v8-logs-list">${logsBundle.html}</div>
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">DAILY BOUNTIES</div>
        ${bountiesHtml}
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">BLACK-BOX CODEX · ${codexSet.size}/${codexKeys.length} · ACHIEVEMENTS ${achDone}/${IRONREEF_ACHIEVEMENTS.length}</div>
        <div style="max-height:190px;overflow-y:auto;">${codexHtml}</div>
      </div>
    </div>`;
}

export function bindV8JournalAudioButtons(rootEl, onPlayAudioLog = () => {}, onSearchChange = null) {
  if (!rootEl) return;
  const btns = rootEl.querySelectorAll('[data-vo-key]');
  for (let i = 0; i < btns.length; i++) {
    const b = btns[i];
    b.addEventListener('click', () => {
      const k = b.dataset.voKey;
      if (k) onPlayAudioLog(k, { speaker: b.dataset.voSpeaker || '', text: b.dataset.voText || '' });
    });
  }
  const srch = rootEl.querySelector('[data-journal-search]');
  if (srch && typeof onSearchChange === 'function') {
    srch.addEventListener('input', (ev) => onSearchChange(ev.target.value || ''));
  }
}
