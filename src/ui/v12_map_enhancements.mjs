// Ironreef v12.0: Crystal-Clear Bathymetric Map Enhancements.
// Draws pulsing Gold Target Ring + Dashed Route Line to Active Objective,
// 8 Side Quest hex markers, and interactive Legend / Track / Dry-Dock bar.

import { V12_SIDE_QUESTS, getQuestWorldPos } from '../sim/v12_wayfinding_and_quests.mjs';
import { V13_APEX_HUNTS, V13_EXTRA_POIS } from '../sim/v13_campaign_catalog.mjs';
import { getApexHuntWorldPos } from '../sim/v13_sovereign_campaign.mjs';

export function drawV12MapOverlays(ctx, {
  w,
  h,
  worldToPx,
  lastState,
  activeWaypoint = null,
  seed = 1337,
  placedBoxes = [],
} = {}) {
  if (!ctx || typeof worldToPx !== 'function') return;
  const lp = lastState?.player;
  const qs = lastState?.v12Quests || { completedQuestIds: [], trackedQuestId: null };
  const doneSet = new Set(qs.completedQuestIds || []);

  // 1. Gold Dashed Route Line from Player -> Active Objective
  if (lp?.pos && activeWaypoint?.worldPos) {
    const p1 = worldToPx(lp.pos[0], lp.pos[2], w, h);
    const p2 = worldToPx(activeWaypoint.worldPos[0], activeWaypoint.worldPos[2], w, h);
    ctx.save();
    ctx.setLineDash([9, 7]);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = activeWaypoint.accentHex || '#F59E0B';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.restore();

    // Pulsing Gold Target Ring + "NEXT GOAL" Callout
    const pulseR = 16 + Math.sin(Date.now() * 0.005) * 3.5;
    ctx.save();
    ctx.beginPath(); ctx.arc(p2.x, p2.y, pulseR, 0, Math.PI * 2);
    ctx.strokeStyle = activeWaypoint.accentHex || '#F59E0B';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.beginPath(); ctx.arc(p2.x, p2.y, 7, 0, Math.PI * 2);
    ctx.fillStyle = activeWaypoint.accentHex || '#F59E0B';
    ctx.fill();
    const lbl = activeWaypoint.kind === 'side_quest' ? 'TRACKED QUEST' : 'NEXT GOAL';
    ctx.font = '800 12px Orbitron, sans-serif';
    const tw = ctx.measureText(lbl).width;
    const cands = [
      [p2.x - tw - 16, p2.y - 42],
      [p2.x - tw * 0.5, p2.y - 52],
      [p2.x + 18, p2.y + 28],
      [p2.x + 18, p2.y - 42],
    ];
    const hits = (bx) => placedBoxes.some((o) => !(bx.right < o.left - 4 || bx.left > o.right + 4 || bx.bottom < o.top - 4 || bx.top > o.bottom + 4));
    let lx = Math.max(96, Math.min(w - tw - 18, cands[0][0]));
    let ly = Math.max(26, Math.min(h - 46, cands[0][1]));
    for (const [cx0, cy0] of cands) {
      const tx = Math.max(96, Math.min(w - tw - 18, cx0));
      const ty = Math.max(26, Math.min(h - 46, cy0));
      if (!hits({ left: tx - 6, right: tx + tw + 6, top: ty - 13, bottom: ty + 6 })) { lx = tx; ly = ty; break; }
    }
    ctx.strokeStyle = activeWaypoint.accentHex || '#F59E0B';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(p2.x, p2.y - 12); ctx.lineTo(lx + tw * 0.5, ly + 6); ctx.stroke();
    ctx.fillStyle = 'rgba(4,12,24,0.92)';
    ctx.fillRect(lx - 6, ly - 13, tw + 12, 19);
    ctx.strokeRect(lx - 6, ly - 13, tw + 12, 19);
    ctx.fillStyle = '#FFFBEB';
    ctx.fillText(lbl, lx, ly);
    ctx.restore();
  }

  // 2. All 8 Side Quest Hex Icons
  for (let i = 0; i < V12_SIDE_QUESTS.length; i++) {
    const q = V12_SIDE_QUESTS[i];
    const qp = getQuestWorldPos(q, seed);
    const pt = worldToPx(qp[0], qp[2], w, h);
    const done = doneSet.has(q.id);
    const tracked = qs.trackedQuestId === q.id;
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.beginPath();
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2 - Math.PI / 2;
      const hx = Math.cos(a) * (tracked ? 9 : 7);
      const hy = Math.sin(a) * (tracked ? 9 : 7);
      if (s === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.fillStyle = done ? 'rgba(94,234,212,0.30)' : tracked ? 'rgba(45,212,191,0.55)' : 'rgba(13,10,18,0.80)';
    ctx.fill();
    ctx.lineWidth = tracked ? 2.4 : 1.6;
    ctx.strokeStyle = done ? '#5EEAD4' : '#2DD4BF';
    ctx.stroke();
    ctx.restore();
  }

  // 2b. v13 Deep-Ocean Extra POIs (16) & 6 Named Apex World Boss Hunts (crimson reticles)
  const v13 = lastState?.v13Campaign || {};
  const extraFound = new Set(v13.discoveredExtraPoiIds || []);
  for (let i = 0; i < V13_EXTRA_POIS.length; i++) {
    const poi = V13_EXTRA_POIS[i];
    const pt = worldToPx(poi.pos[0], poi.pos[2], w, h);
    const found = extraFound.has(poi.id);
    ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = found ? '#38BDF8' : 'rgba(148,163,184,0.26)';
    ctx.strokeStyle = found ? '#E0F2FE' : 'rgba(148,163,184,0.58)';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-3.5, -3.5, 7, 7); ctx.strokeRect(-3.5, -3.5, 7, 7);
    ctx.restore();
  }
  const doneHunts = new Set(v13.completedHuntIds || []);
  for (let i = 0; i < V13_APEX_HUNTS.length; i++) {
    const hnt = V13_APEX_HUNTS[i];
    if (doneHunts.has(hnt.id)) continue;
    const hp = getApexHuntWorldPos(hnt, seed);
    const pt = worldToPx(hp[0], hp[2], w, h);
    const tracked = v13.trackedHuntId === hnt.id;
    ctx.save(); ctx.translate(pt.x, pt.y);
    ctx.strokeStyle = '#F43F5E'; ctx.lineWidth = tracked ? 2.4 : 1.6;
    ctx.beginPath(); ctx.arc(0, 0, tracked ? 8 : 6, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(-4, 0); ctx.moveTo(4, 0); ctx.lineTo(9, 0);
    ctx.moveTo(0, -9); ctx.lineTo(0, -4); ctx.moveTo(0, 4); ctx.lineTo(0, 9); ctx.stroke();
    ctx.restore();
  }

  // 3. Bottom-Left Map Legend Strip
  ctx.save();
  const lx = 116, ly = h - 34;
  ctx.fillStyle = 'rgba(4,12,24,0.86)';
  ctx.fillRect(lx, ly, Math.min(580, w - lx - 12), 26);
  ctx.strokeStyle = 'rgba(34,211,238,0.34)';
  ctx.lineWidth = 1;
  ctx.strokeRect(lx, ly, Math.min(580, w - lx - 12), 26);
  ctx.font = '700 12px "Chakra Petch", sans-serif';
  const items = [
    ['#F59E0B', 'NEXT GOAL'],
    ['#2DD4BF', 'SIDE QUEST'],
    ['#22D3EE', 'LANDMARK'],
    ['#F43F5E', 'BOSS'],
    ['#F8FAFC', 'YOU'],
  ];
  let cx = lx + 12;
  for (const [col, label] of items) {
    ctx.fillStyle = col;
    ctx.fillRect(cx, ly + 8, 9, 9);
    ctx.fillStyle = '#E2F1F8';
    ctx.fillText(label, cx + 14, ly + 17);
    cx += ctx.measureText(label).width + 32;
  }
  ctx.restore();
}

export function buildV12SideQuestsHtml(v12Quests = {}, suitPressureTier = 1) {
  const doneSet = new Set(v12Quests?.completedQuestIds || []);
  const trackedId = v12Quests?.trackedQuestId || null;
  const rows = V12_SIDE_QUESTS.map((q) => {
    const done = doneSet.has(q.id);
    const tracked = trackedId === q.id;
    const cur = v12Quests?.progress?.[q.id] || 0;
    const needsSuit = q.requiredSuitTier > suitPressureTier;
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 0;border-bottom:1px solid rgba(148,163,184,0.16);">
      <div style="min-width:0;flex:1;">
        <div style="font-size:12px;font-weight:700;line-height:1.15;color:${done ? '#5EEAD4' : tracked ? '#FDE68A' : '#F8FAFC'};">${q.title}</div>
        <div style="display:flex;align-items:center;gap:4px;font-size:12px;line-height:1.15;color:#CBD5E1;"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${q.plainAction}</span>${!done && q.goalCount ? `<span style="color:#67E8F9;flex-shrink:0;font-variant-numeric:tabular-nums;">${Math.min(q.goalCount, cur)}/${q.goalCount}</span>` : ''}<span style="color:#FDE68A;flex-shrink:0;">+${q.rewardCr} CR</span></div>
      </div>
      ${done
        ? '<span style="font-size:12px;color:#5EEAD4;font-weight:700;">DONE</span>'
        : `<div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">${needsSuit ? `<span style="font-size:12px;color:#FDE68A;border:1px solid rgba(245,158,11,0.55);padding:1px 4px;">MK ${q.requiredSuitTier}</span>` : ''}<button class="ir-v8-bell-btn" data-track-quest="${q.id}" type="button" style="padding:3px 7px;${tracked ? 'border-color:#2DD4BF;color:#99F6E4;' : needsSuit ? 'opacity:0.78;border-color:rgba(148,163,184,0.5);' : ''}">${tracked ? 'UNTRACK' : 'TRACK'}</button></div>`}
    </div>`;
  }).join('');
  return `<div class="ir-v8-j-card"><div class="ir-v8-j-sub">SIDE QUESTS · ${doneSet.size}/${V12_SIDE_QUESTS.length} COMPLETE</div>${rows}</div>`;
}
