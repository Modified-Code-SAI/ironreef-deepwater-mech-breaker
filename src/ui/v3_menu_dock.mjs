// IRONREEF v3.0: Abyssal Descent — Bathysphere Glass-Blade Title Command Dock
// Renders desktop left-rail / mobile bottom-dock Title UI with IRONREEF logotype, Rank/Salvage badge,
// amber DEPLOY DIVE CTA, inline 6-Operation Briefing Card, nav rail, integrated Bottom Quick-Room Strip,
// tactile dry-cockpit hover/confirm audio callbacks, and keyboard/gamepad focus navigation.

import { t } from '../i18n/index.mjs';

const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const stripEmoji = (s) => String(s || '').replace(EMOJI_RE, '').trim();

export const OP_TARGET_SVGS = Object.freeze({
  vault: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="2.5" width="11" height="11" rx="1"/><circle cx="8" cy="8" r="2.5"/></svg>',
  purge: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="5"/><line x1="8" y1="1.5" x2="8" y2="4.5"/><line x1="8" y1="11.5" x2="8" y2="14.5"/><line x1="1.5" y1="8" x2="4.5" y2="8"/><line x1="11.5" y1="8" x2="14.5" y2="8"/></svg>',
  boss: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="8,1.5 14.5,8 8,14.5 1.5,8"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>',
  apex: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="8,1 14,4.5 14,11.5 8,15 2,11.5 2,4.5"/><polygon points="8,4.5 11,8 8,11.5 5,8" fill="currentColor"/></svg>',
  endless: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 5.5a2.5 2.5 0 1 0 0 5c1.8 0 2.7-1.6 3-2.5.3-.9 1.2-2.5 3-2.5a2.5 2.5 0 1 1 0 5c-1.8 0-2.7-1.6-3-2.5-.3-.9-1.2-2.5-3-2.5Z"/></svg>',
  pvpve: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 13L13 3M9 3H13V7"/><path d="M13 13L3 3M7 3H3V7"/></svg>',
});

const CHEVRON_SVG = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square"><polyline points="5,3 11,8 5,13"/></svg>';
const BRACKETS_SVG =
  '<svg class="ir-dock-brackets" viewBox="0 0 400 560" preserveAspectRatio="none" fill="none" aria-hidden="true">' +
  '<path d="M22 2 L4 20 L4 74" stroke="#22D3EE" stroke-width="2" />' +
  '<path d="M378 2 L396 20 L396 74" stroke="#22D3EE" stroke-width="1.5" stroke-opacity="0.7" />' +
  '<path d="M4 486 L4 540 L22 558 L96 558" stroke="#22D3EE" stroke-width="2" />' +
  '<path d="M396 486 L396 540 L378 558 L314 558" stroke="#F59E0B" stroke-width="1.6" stroke-opacity="0.82" /></svg>';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateQuickRoomCode(seed = 0) {
  if (!(seed > 0)) return 'K7M4';
  let x = Math.floor(seed) >>> 0;
  let out = '';
  for (let i = 0; i < 4; i++) {
    x = (x * 1664525 + 1013904223) >>> 0;
    out += ROOM_ALPHABET[x % ROOM_ALPHABET.length];
  }
  return out;
}

export function buildOperationBriefingData(op, profile = {}) {
  const safeOp = op || { id: 'op_1_sunlit_shelf', code: 'OP 01', label: 'REEF RECLAMATION', mode: 'coop_pve', targetSalvage: 1800 };
  const id = safeOp.id || 'op_1_sunlit_shelf';
  let shelfBadge = 'SHELF I', shelfTier = 1, iconKey = 'vault', isCampaign = true;
  if (id === 'op_2_dreadnought_purge') { shelfBadge = 'SHELF II'; shelfTier = 2; iconKey = 'purge'; }
  else if (id === 'op_3_charybdis_abyss') { shelfBadge = 'SHELF III'; shelfTier = 3; iconKey = 'boss'; }
  else if (id === 'op_4_apex_boss_raid') { shelfBadge = 'HADAL APEX'; shelfTier = 3; iconKey = 'apex'; }
  else if (id === 'endless_abyss' || safeOp.endless) { shelfBadge = 'DEEP ABYSS'; shelfTier = 3; iconKey = 'endless'; isCampaign = false; }
  else if (id === 'pvpve_2v2' || safeOp.mode === 'pvpve_2v2') { shelfBadge = '2V2 ARENA'; shelfTier = 2; iconKey = 'pvpve'; isCampaign = false; }
  const targetText = safeOp.endless
    ? `BEST ${profile?.careerStats?.endlessBestSalvage || 0}`
    : isCampaign
      ? (safeOp.bossRequired ? t('title.opTargetBoss') : t('title.opTargetStages'))
      : `TARGET ${safeOp.targetSalvage || 2500}`;
  const isDefaultOp1 = id === 'op_1_sunlit_shelf';
  return {
    id,
    code: isDefaultOp1 ? '' : stripEmoji(safeOp.code || 'OP 01'),
    title: isDefaultOp1 ? t('title.op1Subtitle') : stripEmoji(safeOp.label || safeOp.title || 'REEF RECLAMATION'),
    shelfBadge,
    shelfTier,
    targetText,
    targetIconSvg: OP_TARGET_SVGS[iconKey] || OP_TARGET_SVGS.vault,
    bestGrade: profile?.bestGrades?.[id] || '',
  };
}

export function createV3TitleDock({
  titleBlade,
  getProfile = () => ({}),
  getSelectedOperation = () => ({}),
  getPilotRankInfo = () => ({ rank: 1, title: 'CADET DIVER' }),
  getSelectedMode = () => 'coop_pve',
  getActiveRoomCode = () => '',
  getIsRoomHost = () => false,
  getWingmanMode = () => 'solo',
  getMissionGuidance = () => true,
  onCycleOperation = () => {},
  onDeployDive = () => {},
  onTrainingDive = () => {},
  onOpenMechBay = () => {},
  onOpenOnline = () => {},
  onOpenOptions = () => {},
  onSelectMode = () => {},
  onSelectWingmanMode = () => {},
  onToggleGuidance = () => {},
  onHostRoom = async () => ({ ok: false }),
  onJoinRoom = async () => ({ ok: false }),
  onCopyInvite = () => {},
  audioCallbacks = {},
  trainingLabel = 'TRAINING DIVE',
} = {}) {
  if (!titleBlade) return { render: () => {}, syncRoomState: () => {}, setQuickCode: () => {}, destroy: () => {} };

  let draftRoomCode = generateQuickRoomCode(0);
  let userEditedCode = false;
  let actionFlashTimer = null;

  const playHover = () => audioCallbacks?.onHover?.();
  const playConfirm = () => audioCallbacks?.onConfirm?.();
  const playTab = () => (typeof audioCallbacks?.onTab === 'function' ? audioCallbacks.onTab() : playConfirm());

  titleBlade.innerHTML = `
    <div class="ir-glass-dock-frame ir-v3-dock">
      <div class="ir-dock-amber-rail" aria-hidden="true"></div>
      ${BRACKETS_SVG}
      <div class="ir-glass-dock">
        <div class="ir-dock-header">
          <div class="ir-dock-logo">IRONREEF</div>
          <div class="ir-dock-subhead">DEEPWATER MECH-BREAKER</div>
          <div class="ir-dock-pilot-bar">
            <span class="ir-dock-rank-lbl" id="ir-dock-rank-lbl">RANK 1 · CADET DIVER</span>
            <span class="ir-dock-bank-lbl" id="ir-dock-bank-lbl">450 CR</span>
          </div>
        </div>
        <button class="ir-dock-cta" id="ir-btn-quick" data-primary="true" type="button">
          <span>${t('title.deploy')}</span><span class="ir-cta-chev">${CHEVRON_SVG}</span>
        </button>
        <div class="ir-op-briefing" id="ir-op-briefing">
          <button class="ir-op-arrow" id="ir-title-op-prev" type="button" aria-label="Previous Operation">&lt;</button>
          <button class="ir-op-brief-body" id="ir-title-op-btn" type="button" title="Cycle Expedition Operation">
            <div class="ir-op-brief-top">
              <span class="ir-op-brief-title" id="ir-title-op-lbl">OP 01 · REEF RECLAMATION</span>
              <span class="ir-op-grade-chip" id="ir-title-op-grade">--</span>
            </div>
            <div class="ir-op-brief-meta">
              <span class="ir-op-shelf-badge" id="ir-title-op-shelf" data-tier="1">SHELF I</span>
              <span class="ir-op-target-chip" id="ir-title-op-target">${OP_TARGET_SVGS.vault}<span>TARGET 1800</span></span>
            </div>
          </button>
          <button class="ir-op-arrow" id="ir-title-op-next" type="button" aria-label="Next Operation">&gt;</button>
        </div>
        <div class="ir-v4-predive-row" id="ir-v4-predive-row">
          <div class="ir-v4-squad-pills" role="group" aria-label="Squad Wingmen">
            <button class="ir-v4-pill" id="ir-squad-solo" data-wingman="solo" data-active="true" type="button">SOLO</button>
            <button class="ir-v4-pill" id="ir-squad-1" data-wingman="escort_1" data-active="false" type="button">+1 WING</button>
            <button class="ir-v4-pill" id="ir-squad-2" data-wingman="escort_2" data-active="false" type="button">+2 WING</button>
          </div>
          <button class="ir-v4-pill ir-v4-guide-pill" id="ir-title-guidance-btn" data-active="true" type="button">GUIDANCE ON</button>
        </div>
        <div class="ir-dock-nav">
          <button class="ir-btn" id="ir-btn-mechbay" type="button"><span>${t('title.mechBay')}</span><span>&gt;</span></button>
          <button class="ir-btn" id="ir-btn-online" type="button"><span>${t('title.online')}</span><span>&gt;</span></button>
          <div class="ir-dock-nav-sec">
            <button class="ir-btn ir-btn-sm" id="ir-btn-options" type="button" style="min-width:0;overflow:hidden;"><span style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${t('title.options')}</span><span style="flex-shrink:0;">&gt;</span></button>
            <button class="ir-btn ir-btn-sm" id="ir-btn-training" type="button" style="min-width:0;overflow:hidden;"><span style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${stripEmoji(t('title.training') || trainingLabel)}</span><span style="color:#F59E0B;flex-shrink:0;">60S</span></button>
          </div>
        </div>
        <div class="ir-quick-room" id="ir-title-quick-room">
          <input class="ir-qr-code" id="ir-title-room-code" maxlength="4" value="${draftRoomCode}" aria-label="Room Code" autocomplete="off" spellcheck="false" />
          <div class="ir-qr-pills">
            <button class="ir-qr-pill" id="ir-title-mode-coop" type="button" data-active="true"><span class="ir-qr-dot"></span><span>CO-OP</span></button>
            <button class="ir-qr-pill" id="ir-title-mode-2v2" type="button" data-active="false"><span class="ir-qr-dot"></span><span>2V2</span></button>
          </div>
          <button class="ir-qr-action" id="ir-title-room-action" data-v3-quick-host="true" type="button">HOST/COPY</button>
        </div>
      </div>
    </div>`;

  const codeInput = titleBlade.querySelector('#ir-title-room-code');
  const actionBtn = titleBlade.querySelector('#ir-title-room-action');
  const coopPill = titleBlade.querySelector('#ir-title-mode-coop');
  const pvpPill = titleBlade.querySelector('#ir-title-mode-2v2');
  const squadPills = Array.from(titleBlade.querySelectorAll('[data-wingman]'));
  const guidanceBtn = titleBlade.querySelector('#ir-title-guidance-btn');

  const syncActionLabel = () => {
    if (!actionBtn || actionFlashTimer) return;
    const hosted = getActiveRoomCode() || '';
    const typed = (codeInput?.value || '').trim().toUpperCase();
    if (userEditedCode && typed.length === 4 && typed !== hosted) actionBtn.textContent = 'JOIN';
    else if (hosted && getIsRoomHost()) actionBtn.textContent = 'COPY';
    else actionBtn.textContent = 'HOST/COPY';
  };

  const flashActionLabel = (text, durationMs = 1500) => {
    if (!actionBtn) return;
    actionBtn.textContent = text;
    if (actionFlashTimer) clearTimeout(actionFlashTimer);
    actionFlashTimer = setTimeout(() => { actionFlashTimer = null; syncActionLabel(); }, durationMs);
  };

  const render = () => {
    const profile = getProfile() || {};
    const rankInfo = getPilotRankInfo(profile.totalSalvageEarned || 0);
    const rankEl = titleBlade.querySelector('#ir-dock-rank-lbl');
    const bankEl = titleBlade.querySelector('#ir-dock-bank-lbl');
    if (rankEl) rankEl.textContent = `RANK ${rankInfo.rank} · ${stripEmoji(rankInfo.title)}`;
    if (bankEl) bankEl.textContent = `${Math.round(profile.salvageBank || 0)} CR`;

    const b = buildOperationBriefingData(getSelectedOperation(), profile);
    const lblEl = titleBlade.querySelector('#ir-title-op-lbl');
    const gradeEl = titleBlade.querySelector('#ir-title-op-grade');
    const shelfEl = titleBlade.querySelector('#ir-title-op-shelf');
    const targetEl = titleBlade.querySelector('#ir-title-op-target');
    if (lblEl) lblEl.textContent = b.code ? `${b.code} · ${b.title}` : b.title;
    if (gradeEl) { gradeEl.textContent = b.bestGrade || '--'; gradeEl.dataset.grade = b.bestGrade || ''; }
    if (shelfEl) { shelfEl.textContent = b.shelfBadge; shelfEl.dataset.tier = String(b.shelfTier); }
    if (targetEl) targetEl.innerHTML = `${b.targetIconSvg}<span>${b.targetText}</span>`;

    const mode = getSelectedMode();
    if (coopPill) coopPill.dataset.active = String(mode !== 'pvpve_2v2');
    if (pvpPill) pvpPill.dataset.active = String(mode === 'pvpve_2v2');

    const wingman = getWingmanMode() || profile.wingmanMode || 'solo';
    for (let i = 0; i < squadPills.length; i++) {
      squadPills[i].dataset.active = String(squadPills[i].dataset.wingman === wingman);
    }
    const guideOn = getMissionGuidance() !== false;
    if (guidanceBtn) {
      guidanceBtn.dataset.active = String(guideOn);
      guidanceBtn.textContent = guideOn ? 'GUIDANCE ON' : 'GUIDANCE OFF';
    }
    syncActionLabel();
  };

  const syncRoomState = ({ roomCode = '', mode = '' } = {}) => {
    if (roomCode && codeInput) {
      draftRoomCode = String(roomCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      codeInput.value = draftRoomCode;
      userEditedCode = false;
    }
    if (mode && coopPill && pvpPill) {
      coopPill.dataset.active = String(mode !== 'pvpve_2v2');
      pvpPill.dataset.active = String(mode === 'pvpve_2v2');
    }
    syncActionLabel();
  };

  const handleRoomAction = async () => {
    const typed = (codeInput?.value || '').trim().toUpperCase();
    const hosted = getActiveRoomCode() || '';
    playConfirm();
    if (userEditedCode && typed.length === 4 && typed !== hosted) {
      flashActionLabel('LINKING', 2500);
      const res = await onJoinRoom(typed);
      if (res && res.ok !== false) { userEditedCode = false; flashActionLabel('LINKED', 1200); }
      else flashActionLabel('NO HOST', 1600);
      return;
    }
    if (hosted && getIsRoomHost()) {
      onCopyInvite(hosted);
      flashActionLabel('COPIED', 1500);
      return;
    }
    const res = await onHostRoom();
    const code = typeof res === 'string' ? res : res?.roomCode || '';
    if (code) {
      syncRoomState({ roomCode: code });
      onCopyInvite(code);
      flashActionLabel('COPIED', 1500);
    }
  };

  titleBlade.querySelectorAll('button, input').forEach((el) => {
    el.addEventListener('mouseenter', playHover);
    el.addEventListener('focus', playHover);
  });
  titleBlade.querySelector('#ir-btn-quick')?.addEventListener('click', () => { playConfirm(); onDeployDive(); });
  titleBlade.querySelector('#ir-title-op-prev')?.addEventListener('click', () => { playTab(); onCycleOperation(-1); render(); });
  titleBlade.querySelector('#ir-title-op-next')?.addEventListener('click', () => { playTab(); onCycleOperation(1); render(); });
  titleBlade.querySelector('#ir-title-op-btn')?.addEventListener('click', () => { playTab(); onCycleOperation(1); render(); });
  titleBlade.querySelector('#ir-btn-mechbay')?.addEventListener('click', () => { playConfirm(); onOpenMechBay(); });
  titleBlade.querySelector('#ir-btn-online')?.addEventListener('click', () => { playConfirm(); onOpenOnline(); });
  titleBlade.querySelector('#ir-btn-options')?.addEventListener('click', () => { playConfirm(); onOpenOptions(); });
  titleBlade.querySelector('#ir-btn-training')?.addEventListener('click', () => { playConfirm(); onTrainingDive(); });
  coopPill?.addEventListener('click', () => { playTab(); onSelectMode('coop_pve'); render(); });
  pvpPill?.addEventListener('click', () => { playTab(); onSelectMode('pvpve_2v2'); render(); });
  squadPills.forEach((btn) => {
    btn.addEventListener('click', () => {
      playTab();
      onSelectWingmanMode(btn.dataset.wingman || 'solo');
      render();
    });
  });
  guidanceBtn?.addEventListener('click', () => {
    playTab();
    onToggleGuidance();
    render();
  });
  actionBtn?.addEventListener('click', handleRoomAction);

  codeInput?.addEventListener('input', () => {
    const clean = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    codeInput.value = clean;
    draftRoomCode = clean;
    userEditedCode = clean.length > 0 && clean !== (getActiveRoomCode() || '');
    syncActionLabel();
  });
  codeInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); handleRoomAction(); }
  });

  const onDockKeyDown = (e) => {
    if (e.target === codeInput) return;
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target?.closest?.('#ir-op-briefing')) {
      e.preventDefault();
      playTab();
      onCycleOperation(e.key === 'ArrowLeft' ? -1 : 1);
      render();
    }
  };
  titleBlade.addEventListener('keydown', onDockKeyDown);

  render();
  return {
    render,
    syncRoomState,
    setQuickCode: (code) => syncRoomState({ roomCode: code }),
    destroy: () => {
      if (actionFlashTimer) clearTimeout(actionFlashTimer);
      titleBlade.removeEventListener('keydown', onDockKeyDown);
    },
  };
}
