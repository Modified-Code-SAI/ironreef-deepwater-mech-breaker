// Ironreef v8.0: Story Journal, Character Dossiers & Replayable Audio Logs Panel (Plate 05).
// Displays active Act I-III mission steps, Handler Mara Vane / Dr. Mireille Sato / Captain Rook Kestrel
// portraits, unlocked POI/Story VO Audio Logs (clickable replay), and discovery progress.

import { V8_CHARACTERS, V8_STORY_MISSIONS, V8_WORLD_POIS } from '../sim/v8_open_world_campaign.mjs';

export function buildV8JournalHtml({ v8Campaign = {}, completedMissionIds = [], discoveredPoiIds = [] } = {}) {
  const mIdx = Math.max(0, Math.min(V8_STORY_MISSIONS.length - 1, Number(v8Campaign.activeMissionIndex) || 0));
  const sIdx = Math.max(0, Number(v8Campaign.activeStepIndex) || 0);
  const doneSet = new Set(completedMissionIds.length ? completedMissionIds : v8Campaign.completedMissionIds || []);
  const discSet = new Set(discoveredPoiIds.length ? discoveredPoiIds : v8Campaign.discoveredPoiIds || ['poi_dry_dock']);
  const logSet = new Set(v8Campaign.unlockedAudioLogIds || ['v8_poi_dock']);
  const active = V8_STORY_MISSIONS[mIdx];

  const stepsHtml = active.steps.map((st, idx) => {
    const done = doneSet.has(active.id) || idx < sIdx;
    const isNow = !done && idx === sIdx;
    return `<div class="ir-v8-step" data-state="${done ? 'done' : isNow ? 'now' : 'todo'}">
      <span class="ir-v8-step-dot"></span>
      <span>${st.label}</span>
    </div>`;
  }).join('');

  const charsHtml = Object.values(V8_CHARACTERS).map((c) => `
    <div class="ir-v8-dossier">
      <img src="${c.portraitPath}" alt="${c.name}" class="ir-v8-dossier-img" />
      <div class="ir-v8-dossier-name" style="color:${c.accentHex}">${c.name.replace(/^HANDLER |^CAPTAIN |^DR\. /, '')}</div>
      <div class="ir-v8-dossier-role">${c.callsign}</div>
    </div>
  `).join('');

  const logEntries = [];
  for (const m of V8_STORY_MISSIONS) {
    for (const st of m.steps) {
      if (logSet.has(st.voKey)) {
        const ch = V8_CHARACTERS[st.speakerId] || V8_CHARACTERS.vane;
        logEntries.push({ voKey: st.voKey, title: `${m.code} · ${st.label}`, speaker: ch.name, text: st.dialogueText, hex: ch.accentHex });
      }
    }
  }
  for (const p of V8_WORLD_POIS) {
    if (logSet.has(p.voKey)) {
      const ch = V8_CHARACTERS[p.speakerId] || V8_CHARACTERS.vane;
      logEntries.push({ voKey: p.voKey, title: p.logTitle, speaker: ch.name, text: p.logText, hex: ch.accentHex });
    }
  }

  const logsHtml = logEntries.slice(-8).reverse().map((l) => `
    <button class="ir-v8-log-btn" type="button" data-vo-key="${l.voKey}" title="${l.title}">
      <span class="ir-v8-log-play">&#9654;</span>
      <span class="ir-v8-log-meta">
        <strong class="ir-v8-log-title" style="color:${l.hex}">${l.title}</strong>
        <small>${l.speaker}</small>
      </span>
    </button>
  `).join('');

  return `
    <div class="ir-v8-journal-wrap">
      <div class="ir-v8-j-card ir-v8-j-active">
        <div class="ir-v8-j-eyebrow">${active.act} · ${active.code}</div>
        <div class="ir-v8-j-title">${active.title}</div>
        <p class="ir-v8-j-sum">${active.summary}</p>
        <div class="ir-v8-steps">${stepsHtml}</div>
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">CHARACTER DOSSIER</div>
        <div class="ir-v8-dossier-row">${charsHtml}</div>
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">RECOVERED AUDIO LOGS · ${discSet.size}/${V8_WORLD_POIS.length} POIS</div>
        <div class="ir-v8-logs-list">${logsHtml || '<div class="ir-v8-j-empty">No transmissions logged yet.</div>'}</div>
      </div>
    </div>
  `;
}

export function bindV8JournalAudioButtons(rootEl, onPlayAudioLog = () => {}) {
  if (!rootEl) return;
  const btns = rootEl.querySelectorAll('[data-vo-key]');
  for (let i = 0; i < btns.length; i++) {
    const b = btns[i];
    b.addEventListener('click', () => {
      const k = b.dataset.voKey;
      if (k) onPlayAudioLog(k);
    });
  }
}
