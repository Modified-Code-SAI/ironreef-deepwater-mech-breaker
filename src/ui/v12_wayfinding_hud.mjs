// Ironreef v12.0: Universal Wayfinding HUD (Ages 7-85 Clarity, Zero Emojis, >= 12px Text).
// Hosts inside #hud-safezone:
//   1. 3D-to-screen projected Objective Diamond + off-screen directional arrow + ▲ UP / ▼ DOWN cue
//   2. Compact circular Sonar Mini-Radar (112x112, 30 Hz throttled, zero per-frame DOM alloc)
//   3. Friendly 5-step First-Dive Coach pill (live auto-check + SKIP button)
//   4. Non-blocking celebratory Toast & Mission Complete Banner queue + Upgrade/Reward ready chips.

import { applyHudExclusion, collectActiveHudExclusionRects } from './v9_hud_and_map_polish.mjs';

export const V12_WF_STYLE_ID = 'ironreef-v12-wayfinding-styles';

const COACH_STEPS = Object.freeze([
  Object.freeze({ id: 'move', key: 'WASD', text: 'Walk or swim forward' }),
  Object.freeze({ id: 'depth', key: 'SPACE / CTRL', text: 'Swim up or dive down' }),
  Object.freeze({ id: 'sonar', key: 'Q', text: 'Ping Sonar for glowing trail' }),
  Object.freeze({ id: 'fire', key: 'CLICK / X', text: 'Fire weapon · Parry gold flashes' }),
  Object.freeze({ id: 'menus', key: 'M / I / K', text: 'Map · Upgrades · Rewards' }),
]);

const WF_CSS = `
.ir-v12-wf { position:absolute; inset:0; pointer-events:none; z-index:45; font-family:'Chakra Petch',system-ui,sans-serif; color:#F2EFE9; display:none; }
.ir-v12-wf[data-visible="true"] { display:block; }
.ir-v12-wp { position:absolute; left:0; top:0; transform:translate(-50%,-50%); display:none; flex-direction:column; align-items:center; gap:2px; pointer-events:none; will-change:left,top; }
.ir-v12-wp-head { position:relative; width:34px; height:34px; display:flex; align-items:center; justify-content:center; }
.ir-v12-wp-arrow { position:absolute; inset:-4px; display:none; align-items:center; justify-content:center; }
.ir-v12-wp[data-offscreen="true"] .ir-v12-wp-arrow { display:flex; }
.ir-v12-wp-tag { padding:2px 7px; background:rgba(8,17,30,0.90); border:1px solid rgba(245,158,11,0.72); border-radius:2px; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.06em; color:#FDE68A; white-space:nowrap; font-variant-numeric:tabular-nums; text-shadow:0 1px 3px rgba(0,0,0,0.95); }
.ir-v12-wp-tag[data-kind="side_quest"] { border-color:rgba(45,212,191,0.8); color:#99F6E4; }
.ir-v12-wp-tag[data-kind="boss"] { border-color:rgba(244,63,94,0.85); color:#FECDD3; }
.ir-v12-wp-tag[data-kind="custom"] { border-color:rgba(56,189,248,0.85); color:#BAE6FD; }
.ir-v12-wp-sub { font-size:12px; font-weight:700; color:#F8FAFC; padding:1px 6px; background:rgba(4,11,22,0.78); border-radius:2px; font-variant-numeric:tabular-nums; white-space:nowrap; }
.ir-v12-radar { position:absolute; bottom:168px; left:18px; width:100px; height:100px; border-radius:50%; background:rgba(5,13,24,0.86); border:1.5px solid rgba(34,211,238,0.52); box-shadow:0 6px 22px rgba(2,8,18,0.68),inset 0 0 18px rgba(34,211,238,0.14); overflow:hidden; pointer-events:none; }
.ir-v12-radar canvas { width:100%; height:100%; display:block; }
.ir-v12-coach { position:absolute; top:54px; left:50%; transform:translateX(-50%); display:none; align-items:center; gap:10px; padding:6px 14px; background:rgba(8,18,32,0.92); border:1px solid rgba(34,211,238,0.55); border-left:3px solid #F59E0B; border-radius:3px; pointer-events:auto; max-width:min(540px,54%); white-space:nowrap; transition:opacity 180ms ease; }
.ir-v12-coach[data-open="true"] { display:flex; }
body[data-v15-boss-open="true"] .ir-v12-coach,body[data-v12-biome-open="true"] .ir-v12-coach,body[data-v13-decision-open="true"] .ir-v12-coach,body[data-v12-biome-open="true"] .ir-v12-wp { opacity:0 !important; pointer-events:none !important; }
.ir-v12-coach-key { padding:2px 7px; background:rgba(245,158,11,0.20); border:1px solid #F59E0B; color:#FDE68A; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.06em; }
.ir-v12-coach-txt { font-size:12.5px; font-weight:600; color:#F8FAFC; }
.ir-v12-coach-step { font-family:'Orbitron',sans-serif; font-size:12px; color:#67E8F9; font-variant-numeric:tabular-nums; }
.ir-v12-coach-skip { background:transparent; border:1px solid rgba(148,163,184,0.45); color:#CBD5E1; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; padding:2px 7px; cursor:pointer; }
.ir-v12-toast { position:fixed; top:56px; right:18px; left:auto; transform:none; z-index:95; display:none; flex-direction:column; align-items:flex-end; gap:2px; padding:7px 14px; background:rgba(8,18,32,0.94); border:1px solid rgba(245,158,11,0.72); border-right:3px solid #F59E0B; min-width:210px; max-width:340px; text-align:right; box-shadow:0 12px 32px rgba(2,8,18,0.72); pointer-events:none; font-family:'Chakra Petch',system-ui,sans-serif; color:#F2EFE9; }
body[data-v8-comms-active="true"]:not([data-v8-deck-open="true"]) .ir-v12-toast { top:176px; }
body[data-v8-deck-open="true"] .ir-v12-toast { top:auto; bottom:56px; left:auto; right:28px; transform:none; align-items:flex-end; text-align:right; }
body[data-v8-deck-open="true"]:not([data-v8-deck-tab="hangar"]) .ir-v12-toast { top:auto; bottom:44px; left:auto; right:24px; transform:none; flex-direction:column; align-items:flex-end; gap:2px; padding:6px 14px; min-width:200px; max-width:340px; height:auto; text-align:right; border-right:3px solid #F59E0B; border-left:1px solid rgba(245,158,11,0.72); box-shadow:0 10px 26px rgba(2,8,18,0.82); white-space:normal; overflow:visible; }
body[data-v8-deck-open="true"]:not([data-v8-deck-tab="hangar"]) .ir-v12-toast-sub { display:block; }
body[data-v8-deck-open="true"]:not([data-v8-deck-tab="hangar"]) .ir-v12-toast-title { font-size:13px; }
body[data-v8-deck-open="true"][data-v8-deck-tab="journal"] .ir-v12-toast,body[data-v8-deck-open="true"][data-v8-deck-tab="skills"] .ir-v12-toast,body[data-v15-boss-open="true"] .ir-v12-toast { display:none !important; }
.ir-v12-toast[data-open="true"] { display:flex; }
.ir-v12-toast[data-tone="cyan"] { border-color:rgba(34,211,238,0.72); border-top-color:#22D3EE; }
.ir-v12-toast[data-tone="teal"] { border-color:rgba(45,212,191,0.76); border-top-color:#2DD4BF; }
.ir-v12-toast-eyebrow { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.12em; color:#FDE68A; }
.ir-v12-toast[data-tone="cyan"] .ir-v12-toast-eyebrow { color:#67E8F9; }
.ir-v12-toast[data-tone="teal"] .ir-v12-toast-eyebrow { color:#99F6E4; }
.ir-v12-toast-title { font-family:'Orbitron',sans-serif; font-size:14px; font-weight:900; color:#F8FAFC; }
.ir-v12-toast-sub { font-size:12px; color:#E2E8F0; font-variant-numeric:tabular-nums; }
.ir-v12-badges { position:absolute; top:14px; right:18px; display:flex; gap:8px; pointer-events:none; }
.ir-v12-chip { display:none; padding:4px 10px; background:rgba(8,18,32,0.92); border:1px solid #F59E0B; color:#FDE68A; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.06em; font-variant-numeric:tabular-nums; }
.ir-v12-chip[data-open="true"] { display:block; }
.ir-v12-chip[data-tone="teal"] { border-color:#2DD4BF; color:#99F6E4; }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V12_WF_STYLE_ID);
  if (!s) { s = document.createElement('style'); s.id = V12_WF_STYLE_ID; document.head.appendChild(s); }
  s.textContent = WF_CSS;
}

export function createV12WayfindingHud({ mountEl = null, onCoachDone = () => {} } = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return {
      setVisible: () => {}, setRadarEnabled: () => {}, startCoach: () => {}, advanceCoach: () => {},
      pushToast: () => {}, update: () => {}, destroy: () => {},
    };
  }
  injectStyle();
  const el = document.createElement('div');
  el.id = 'ir-v12-wayfinding-hud';
  el.className = 'ir-v12-wf';
  el.dataset.visible = 'false';
  el.innerHTML = `
    <div class="ir-v12-wp" id="ir-v12-wp" data-offscreen="false">
      <div class="ir-v12-wp-head">
        <svg viewBox="0 0 34 34" width="32" height="32" fill="none" aria-hidden="true">
          <polygon id="ir-v12-wp-poly" points="17,3 31,17 17,31 3,17" fill="rgba(8,17,30,0.72)" stroke="#F59E0B" stroke-width="2.4"/>
          <circle id="ir-v12-wp-core" cx="17" cy="17" r="3.4" fill="#FDE68A"/>
        </svg>
        <div class="ir-v12-wp-arrow" id="ir-v12-wp-arrow">
          <svg viewBox="0 0 42 42" width="42" height="42" fill="none" aria-hidden="true"><polygon points="41,21 33,15 33,27" fill="#F59E0B"/></svg>
        </div>
      </div>
      <div class="ir-v12-wp-tag" id="ir-v12-wp-tag" data-kind="objective">GOAL · 84M</div>
      <div class="ir-v12-wp-sub" id="ir-v12-wp-sub">LEVEL</div>
    </div>
    <div class="ir-v12-radar" id="ir-v12-radar" aria-label="Sonar Mini-Radar">
      <canvas id="ir-v12-radar-canvas" width="216" height="216"></canvas>
    </div>
    <div class="ir-v12-coach" id="ir-v12-coach" data-open="false" role="status">
      <span class="ir-v12-coach-step" id="ir-v12-coach-step">1/5</span>
      <span class="ir-v12-coach-key" id="ir-v12-coach-key">WASD</span>
      <span class="ir-v12-coach-txt" id="ir-v12-coach-txt">Walk or swim forward</span>
      <button class="ir-v12-coach-skip" id="ir-v12-coach-skip" type="button">SKIP</button>
    </div>
    <div class="ir-v12-badges" id="ir-v12-badges">
      <div class="ir-v12-chip" id="ir-v12-chip-rew" data-open="false" data-tone="teal">REWARD [K]</div>
      <div class="ir-v12-chip" id="ir-v12-chip-up" data-open="false">UPGRADE [I]</div>
    </div>
  `;
  mountEl.appendChild(el);
  const toastEl = document.createElement('div');
  toastEl.className = 'ir-v12-toast'; toastEl.id = 'ir-v12-toast'; toastEl.dataset.open = 'false'; toastEl.dataset.tone = 'amber';
  toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite');
  toastEl.innerHTML = `<div class="ir-v12-toast-eyebrow" id="ir-v12-toast-eye">MISSION COMPLETE</div><div class="ir-v12-toast-title" id="ir-v12-toast-title"></div><div class="ir-v12-toast-sub" id="ir-v12-toast-sub"></div>`;
  document.body.appendChild(toastEl);

  const refs = {
    wp: el.querySelector('#ir-v12-wp'),
    wpPoly: el.querySelector('#ir-v12-wp-poly'),
    wpCore: el.querySelector('#ir-v12-wp-core'),
    wpArrow: el.querySelector('#ir-v12-wp-arrow'),
    wpTag: el.querySelector('#ir-v12-wp-tag'),
    wpSub: el.querySelector('#ir-v12-wp-sub'),
    radarWrap: el.querySelector('#ir-v12-radar'),
    radarCtx: el.querySelector('#ir-v12-radar-canvas')?.getContext('2d') || null,
    coach: el.querySelector('#ir-v12-coach'),
    coachStep: el.querySelector('#ir-v12-coach-step'),
    coachKey: el.querySelector('#ir-v12-coach-key'),
    coachTxt: el.querySelector('#ir-v12-coach-txt'),
    toast: toastEl, toastEye: toastEl.querySelector('#ir-v12-toast-eye'), toastTitle: toastEl.querySelector('#ir-v12-toast-title'), toastSub: toastEl.querySelector('#ir-v12-toast-sub'),
    chipRew: el.querySelector('#ir-v12-chip-rew'),
    chipUp: el.querySelector('#ir-v12-chip-up'),
  };

  let visible = false;
  let radarEnabled = true;
  let radarAccum = 0.05;
  let coachActive = false;
  let coachIdx = 0;
  const toastQueue = [];
  let activeToastRem = 0;
  let lastTagTxt = '', lastSubTxt = '', lastCoachDisp = '', lastWpDisp = 'none', lastWpX = -1, lastWpY = -1, lastWpAng = -999, lastWpOff = '', lastWpCol = '';

  function renderCoach() {
    if (!coachActive || coachIdx >= COACH_STEPS.length) { refs.coach.dataset.open = 'false'; return; }
    const st = COACH_STEPS[coachIdx];
    refs.coach.dataset.open = 'true'; refs.coachStep.textContent = `${coachIdx + 1}/${COACH_STEPS.length}`;
    refs.coachKey.textContent = st.key; refs.coachTxt.textContent = st.text;
  }
  el.querySelector('#ir-v12-coach-skip')?.addEventListener('click', () => { coachActive = false; renderCoach(); onCoachDone(false); });

  function pushToast({ eyebrow = 'UPDATE', title = '', sub = '', tone = 'amber', durationSec = 3.4, priority = false } = {}) {
    if (!title) return;
    const item = { eyebrow, title, sub, tone, durationSec };
    if (priority) {
      toastQueue.length = 0; activeToastRem = 0; toastQueue.push(item); stepToast(0);
      return;
    }
    if (toastQueue.length >= 6) toastQueue.shift();
    toastQueue.push(item);
  }
  function clearToasts() { toastQueue.length = 0; activeToastRem = 0; refs.toast.dataset.open = 'false'; }

  function stepToast(dt) {
    if (activeToastRem > 0) {
      activeToastRem = Math.max(0, activeToastRem - dt);
      if (activeToastRem <= 0) refs.toast.dataset.open = 'false';
      return;
    }
    const next = toastQueue.shift();
    if (!next) return;
    refs.toast.dataset.tone = next.tone || 'amber';
    refs.toastEye.textContent = next.eyebrow || 'UPDATE';
    refs.toastTitle.textContent = next.title || '';
    refs.toastSub.textContent = next.sub || '';
    refs.toast.dataset.open = 'true';
    activeToastRem = next.durationSec || 3.4;
  }

  function drawMiniRadar(player, state, waypoint, elapsedSec) {
    const ctx = refs.radarCtx;
    if (!ctx || !player?.pos) return;
    const w = 216, h = 216, cx = 108, cy = 108, rMax = 96;
    const rangeM = 180;
    ctx.clearRect(0, 0, w, h);

    // Subtle concentric range rings
    ctx.strokeStyle = 'rgba(34,211,238,0.22)';
    ctx.lineWidth = 1.5;
    for (const rr of [32, 64, 96]) {
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
    }
    // Cross axes
    ctx.strokeStyle = 'rgba(34,211,238,0.14)';
    ctx.beginPath(); ctx.moveTo(cx - rMax, cy); ctx.lineTo(cx + rMax, cy); ctx.moveTo(cx, cy - rMax); ctx.lineTo(cx, cy + rMax); ctx.stroke();

    // Rotating sonar sweep wedge (head-up relative to player yaw!)
    const sweep = (elapsedSec * 2.1) % (Math.PI * 2);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sweep);
    const sg = ctx.createLinearGradient(0, 0, 72, -32);
    sg.addColorStop(0, 'rgba(34,211,238,0.34)');
    sg.addColorStop(1, 'rgba(34,211,238,0.0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, rMax, -0.55, 0); ctx.closePath(); ctx.fill();
    ctx.restore();

    const yaw = Number(player.yaw) || 0;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const toRadar = (wx, wz, clampRim = false) => {
      const dx = wx - player.pos[0], dz = wz - player.pos[2];
      // Rotate world offset into player-heading-up space (-Z forward = UP on radar)
      const rx = dx * cosY - dz * sinY;
      const rz = dx * sinY + dz * cosY;
      const d = Math.hypot(rx, rz);
      const frac = clampRim && d > rangeM ? 1.0 : d / rangeM;
      if (frac > 1.02 && !clampRim) return null;
      const scale = d > 0.001 ? (frac * (rMax - 10)) / d : 0;
      return { x: cx + rx * scale, y: cy + rz * scale };
    };

    // Unclaimed salvage vaults (cyan squares)
    const vaults = state?.salvageVaults || [];
    ctx.fillStyle = '#22D3EE';
    for (let i = 0; i < vaults.length; i++) {
      const v = vaults[i];
      if (!v || v.claimed || !v.pos) continue;
      const pt = toRadar(v.pos[0], v.pos[2], false);
      if (pt) ctx.fillRect(pt.x - 4, pt.y - 4, 8, 8);
    }

    // Living enemies (crimson triangles)
    const enemies = state?.enemies || [];
    ctx.fillStyle = '#F43F5E';
    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i];
      if (!en || !en.alive || !en.pos) continue;
      const pt = toRadar(en.pos[0], en.pos[2], false);
      if (!pt) continue;
      ctx.beginPath(); ctx.moveTo(pt.x, pt.y - 6); ctx.lineTo(pt.x + 5, pt.y + 5); ctx.lineTo(pt.x - 5, pt.y + 5); ctx.closePath(); ctx.fill();
    }

    // Active Objective Gold Star (always clamped to radar rim so direction is unmistakable!)
    if (waypoint?.worldPos) {
      const pt = toRadar(waypoint.worldPos[0], waypoint.worldPos[2], true);
      if (pt) {
        ctx.fillStyle = waypoint.accentHex || '#F59E0B';
        ctx.strokeStyle = '#FFFBEB';
        ctx.lineWidth = 2;
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(Math.PI / 4);
        ctx.fillRect(-6, -6, 12, 12); ctx.strokeRect(-6, -6, 12, 12);
        ctx.restore();
      }
    }

    // Player chevron in center
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath(); ctx.moveTo(cx, cy - 10); ctx.lineTo(cx + 7, cy + 8); ctx.lineTo(cx, cy + 4); ctx.lineTo(cx - 7, cy + 8); ctx.closePath(); ctx.fill();
    ctx.font = '800 16px Orbitron, sans-serif';
    ctx.fillStyle = '#67E8F9';
    ctx.textAlign = 'center';
    ctx.fillText('▲', cx, 18);
  }

  function updateWaypointProjection(waypoint, camera, floatingOrigin) {
    if (!waypoint?.worldPos || !camera?.matrixWorldInverse?.elements || !camera?.projectionMatrix?.elements) {
      refs.wp.style.display = 'none';
      return;
    }
    const rawW = window.innerWidth || 1280, vh = Math.max(1, window.innerHeight || 720);
    const vw = Math.max(1, Math.min(rawW, 2560));
    const szLeft = Math.max(0, (rawW - vw) * 0.5);
    const sx = waypoint.worldPos[0] - (Number(floatingOrigin?.originX) || 0), sy = waypoint.worldPos[1] - (Number(floatingOrigin?.originY) || 0), sz = waypoint.worldPos[2] - (Number(floatingOrigin?.originZ) || 0);
    const mv = camera.matrixWorldInverse.elements, vx = mv[0] * sx + mv[4] * sy + mv[8] * sz + mv[12], vy = mv[1] * sx + mv[5] * sy + mv[9] * sz + mv[13], vz = mv[2] * sx + mv[6] * sy + mv[10] * sz + mv[14];
    const cx = vw * 0.5, cy = vh * 0.5, padX = 76, padTop = 94, padBot = 152;
    let px = cx, py = cy, behind = vz >= -0.2;
    if (!behind) {
      const pm = camera.projectionMatrix.elements, cw = pm[3] * vx + pm[7] * vy + pm[11] * vz + pm[15];
      if (cw > 1e-4) { px = ((pm[0] * vx + pm[4] * vy + pm[8] * vz + pm[12]) / cw * 0.5 + 0.5) * vw; py = (-(pm[1] * vx + pm[5] * vy + pm[9] * vz + pm[13]) / cw * 0.5 + 0.5) * vh; } else behind = true;
    }
    const offscreen = behind || px < padX || px > vw - padX || py < padTop || py > vh - padBot;
    let dx = behind ? vx : px - cx, dy = behind ? -vy : py - cy;
    if (Math.hypot(dx, dy) < 1e-3) { dx = 0; dy = behind ? 1 : -1; }
    if (offscreen) {
      const hw = Math.max(40, cx - padX), hh = Math.max(40, Math.min(cy - padTop, vh - padBot - cy));
      const sc = Math.min(Math.abs(dx) > 1e-4 ? hw / Math.abs(dx) : 1e6, Math.abs(dy) > 1e-4 ? hh / Math.abs(dy) : 1e6);
      px = Math.max(padX, Math.min(vw - padX, cx + dx * sc)); py = Math.max(padTop, Math.min(vh - padBot, cy + dy * sc));
    }
    // Never pin downhill quest waypoints onto foreground sand or crates under the mech's boots (S2-10)
    if (Math.abs(px - cx) < 210 && py > vh * 0.44) py = Math.min(py, vh * 0.40);

    const excl = collectActiveHudExclusionRects(document).map((r) => ({
      left: r.left - szLeft, right: r.right - szLeft, top: r.top, bottom: r.bottom,
    }));
    if (px > vw * 0.24 && px < vw * 0.49 && py > vh * 0.48) py = Math.min(py, vh * 0.42);
    const safe = applyHudExclusion(px, py, 108, 64, excl, vw, vh, 10);
    const outX = safe.hidden ? Math.max(88, Math.min(vw - 88, px < vw * 0.5 ? vw * 0.24 : vw * 0.76)) : safe.x;
    const outY = safe.hidden ? Math.max(118, Math.min(vh * 0.42, py)) : safe.y;

    const col = waypoint.accentHex || '#F59E0B', rx = Math.round(outX), ry = Math.round(outY);
    const ang = Math.round((Math.atan2(dy, dx) * 180) / Math.PI), offS = String(offscreen);
    if (lastWpDisp !== 'flex') { lastWpDisp = 'flex'; refs.wp.style.display = 'flex'; }
    if (rx !== lastWpX) { lastWpX = rx; refs.wp.style.left = `${rx}px`; }
    if (ry !== lastWpY) { lastWpY = ry; refs.wp.style.top = `${ry}px`; }
    if (offS !== lastWpOff) { lastWpOff = offS; refs.wp.dataset.offscreen = offS; }
    if (col !== lastWpCol) { lastWpCol = col; refs.wpPoly.setAttribute('stroke', col); refs.wpCore.setAttribute('fill', col); }
    if (ang !== lastWpAng) { lastWpAng = ang; refs.wpArrow.style.transform = `rotate(${ang}deg)`; }
    const nextKind = waypoint.kind || 'objective';
    if (refs.wpTag.dataset.kind !== nextKind) refs.wpTag.dataset.kind = nextKind;
    const nextTag = `${waypoint.badge === 'SIDE QUEST' ? 'QUEST' : waypoint.kind === 'boss' ? 'BOSS' : 'GOAL'} · ${waypoint.distanceM}M`;
    if (nextTag !== lastTagTxt) { lastTagTxt = nextTag; refs.wpTag.textContent = nextTag; }
    const nextSub = waypoint.depthCue === 'LEVEL' ? 'LEVEL' : waypoint.depthCue.startsWith('UP') ? `▲ ${waypoint.depthCue}` : `▼ ${waypoint.depthCue}`;
    if (nextSub !== lastSubTxt) { lastSubTxt = nextSub; refs.wpSub.textContent = nextSub; }
  }

  return {
    setVisible(vis) { visible = Boolean(vis); el.dataset.visible = String(visible); },
    setRadarEnabled(on) { radarEnabled = Boolean(on); refs.radarWrap.style.display = radarEnabled ? 'block' : 'none'; },
    startCoach() { coachActive = true; coachIdx = 0; renderCoach(); },
    advanceCoach(stepId) {
      if (!coachActive) return;
      const cur = COACH_STEPS[coachIdx];
      if (!cur || (stepId && cur.id !== stepId)) return;
      coachIdx += 1;
      if (coachIdx >= COACH_STEPS.length) { coachActive = false; renderCoach(); onCoachDone(true); pushToast({ eyebrow: 'READY TO DIVE', title: 'ALL CONTROLS MASTERED', sub: 'Follow the Gold Star to begin your adventure', tone: 'teal' }); }
      else renderCoach();
    },
    pushToast, clearToasts,
    update({ waypoint = null, player = null, state = null, camera = null, floatingOrigin = null, dt = 0.016, elapsedSec = 0, showGuidance = true, unclaimedRewards = 0, canUpgrade = false } = {}) {
      stepToast(dt);
      if (!visible) return;
      refs.chipRew.dataset.open = String(unclaimedRewards > 0);
      if (unclaimedRewards > 0) refs.chipRew.textContent = `${unclaimedRewards} REWARD${unclaimedRewards > 1 ? 'S' : ''} [K]`;
      refs.chipUp.dataset.open = String(Boolean(canUpgrade));
      if (showGuidance && waypoint) { updateWaypointProjection(waypoint, camera, floatingOrigin); }
      else if (lastWpDisp !== 'none') { lastWpDisp = 'none'; refs.wp.style.display = 'none'; }
      const nextCoachDisp = showGuidance ? '' : 'none';
      if (refs.coach && nextCoachDisp !== lastCoachDisp) { lastCoachDisp = nextCoachDisp; refs.coach.style.display = nextCoachDisp; }
      if (radarEnabled && (radarAccum += dt) >= 0.033) {
        radarAccum = 0;
        drawMiniRadar(player, state, waypoint, elapsedSec);
      }
    },
    destroy() { toastEl.remove(); el.remove(); },
  };
}
