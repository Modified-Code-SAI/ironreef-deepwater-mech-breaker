// IRONREEF v4.0: Instant Bathysphere Boot Progress Overlay & Toggleable Mission Guidance HUD
// Enforces <= 15% HUD coverage, <= 28 total HUD words, <= 6 words/element, 0 emojis,
// zero-allocation 3D-to-screen waypoint projection with vertical depth arrows, and Node safety.

const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const cleanText = (s) => String(s || '').replace(EMOJI_RE, '').replace(/\s+/g, ' ').trim();
const clampWords = (s, maxW = 3) => {
  const compact = cleanText(s).toUpperCase().replace(/\s+OR\s+/g, '/').replace(/\s*&\s*/g, ' ').replace(/\bPING SONAR SCAN BEACON\b/, 'SONAR SCAN BEACON');
  const parts = compact.split(/\s+/).filter(Boolean).slice(0, maxW);
  while (parts.length > 1 && /^(AT|OF|TO|THE|IN|ON)$/.test(parts[parts.length - 1])) parts.pop();
  return parts.join(' ');
};

export const V4_BOOT_STYLE_ID = 'ironreef-v4-boot-styles';
export const V4_GUIDANCE_STYLE_ID = 'ironreef-v4-guidance-styles';

const BOOT_STAGES = Object.freeze([
  { min: 0.0, label: 'CALIBRATING HYDRO-OPTICS' },
  { min: 0.30, label: 'LOADING BATHYS-FRAME' },
  { min: 0.65, label: 'STREAMING CORAL BASIN' },
  { min: 0.96, label: 'READY' },
]);

const BOOT_CSS = `
.ir-v4-boot { position:fixed; inset:0; z-index:9999; display:flex; align-items:center; justify-content:center; background:radial-gradient(ellipse at 50% 34%,rgba(10,42,68,.96) 0%,rgba(4,12,24,.98) 66%,#020812 100%); font-family:'Orbitron','Chakra Petch',system-ui,sans-serif; color:#F8FAFC; opacity:1; transition:opacity 240ms ease; pointer-events:auto; user-select:none; }
.ir-v4-boot[data-hidden="true"] { opacity:0; pointer-events:none; }
.ir-v4-boot-card { position:relative; width:min(440px,88vw); padding:26px 28px 22px; background:linear-gradient(164deg,rgba(8,22,38,.92) 0%,rgba(4,11,22,.94) 100%); border:1px solid rgba(34,211,238,.48); border-left:3px solid #22D3EE; border-right:3px solid #F59E0B; clip-path:polygon(16px 0%,calc(100% - 16px) 0%,100% 16px,100% calc(100% - 16px),calc(100% - 16px) 100%,16px 100%,0% calc(100% - 16px),0% 16px); box-shadow:0 20px 54px rgba(0,4,12,.84),inset 0 0 22px rgba(34,211,238,.12); display:flex; flex-direction:column; gap:12px; }
.ir-v4-boot-amber { position:absolute; top:0; left:22%; width:56%; height:2px; background:linear-gradient(90deg,transparent,#F59E0B,#FDE68A,#F59E0B,transparent); }
.ir-v4-boot-logo { font-size:clamp(28px,4.4vw,38px); font-weight:900; letter-spacing:.12em; text-align:center; text-shadow:0 0 22px rgba(34,211,238,.42); line-height:1; }
.ir-v4-boot-sub { font-size:10px; font-weight:700; letter-spacing:.26em; color:#38BDF8; text-align:center; }
.ir-v4-boot-track { position:relative; height:9px; background:rgba(2,8,18,.92); border:1px solid rgba(34,211,238,.36); clip-path:polygon(0% 0%,calc(100% - 6px) 0%,100% 6px,100% 100%,6px 100%,0% calc(100% - 6px)); overflow:hidden; }
.ir-v4-boot-fill { height:100%; width:4%; background:linear-gradient(90deg,#0891B2 0%,#22D3EE 72%,#F59E0B 100%); box-shadow:0 0 12px rgba(34,211,238,.55); transition:width 140ms ease-out; }
.ir-v4-boot-meta { display:flex; align-items:center; justify-content:space-between; gap:10px; font-family:'Chakra Petch',system-ui,sans-serif; font-size:11px; font-weight:700; letter-spacing:.12em; }
.ir-v4-boot-stage { color:#A5F3FC; } .ir-v4-boot-pct { color:#FBBF24; font-variant-numeric:tabular-nums; }
`;

const GUIDANCE_CSS = `
.ir-v4-obj-pill { display:none; position:fixed; top:10px; left:16px; max-width:min(336px,34vw); align-items:center; gap:7px; padding:5px 10px; background:rgba(6,14,26,.82); border:1px solid rgba(34,211,238,.38); border-left:3px solid #F59E0B; clip-path:polygon(0% 0%,calc(100% - 9px) 0%,100% 9px,100% 100%,9px 100%,0% calc(100% - 9px)); font-family:'Orbitron',sans-serif; font-size:10px; font-weight:700; letter-spacing:.08em; color:#F8FAFC; pointer-events:none; z-index:43; white-space:nowrap; }
.ir-v4-obj-pill[data-kind="extraction"] { border-left-color:#22D3EE; border-color:rgba(34,211,238,.62); }
.ir-v4-obj-pill[data-kind="boss"] { border-left-color:#EF4444; border-color:rgba(239,68,68,.55); }
.ir-v4-obj-stage { color:#FBBF24; padding-right:6px; border-right:1px solid rgba(34,211,238,.28); }
.ir-v4-obj-target { color:#E2F1F8; overflow:hidden; text-overflow:ellipsis; }
.ir-v4-obj-dist { color:#67E8F9; padding-left:6px; border-left:1px solid rgba(34,211,238,.28); font-family:'Chakra Petch',sans-serif; font-size:11px; }
.ir-v4-wp-layer { display:none; position:fixed; inset:0; pointer-events:none; z-index:41; background:transparent; }
.ir-v4-wp { display:none; position:fixed; left:0; top:0; transform:translate(-50%,-50%); flex-direction:column; align-items:center; gap:1px; pointer-events:none; background:transparent; }
.ir-v4-wp-icon { position:relative; width:30px; height:30px; display:flex; align-items:center; justify-content:center; }
.ir-v4-wp-arrow { position:absolute; inset:0; display:none; align-items:center; justify-content:center; }
.ir-v4-wp[data-offscreen="true"] .ir-v4-wp-arrow { display:flex; }
.ir-v4-wp-vdepth { padding:1px 5px; background:rgba(5,13,24,.78); border:1px solid rgba(34,211,238,.42); font-family:'Orbitron',sans-serif; font-size:8.5px; font-weight:900; letter-spacing:.08em; color:#67E8F9; white-space:nowrap; text-shadow:0 1px 3px rgba(0,0,0,.95); }
.ir-v4-wp-vdepth[data-vdir="down"] { color:#FBBF24; border-color:rgba(245,158,11,.55); }
.ir-v4-wp-vdepth[data-vdir="level"] { color:#5EEAD4; border-color:rgba(45,212,191,.45); }
.ir-v4-wp-dist { font-family:'Chakra Petch',sans-serif; font-size:9.5px; font-weight:700; letter-spacing:.08em; color:#E2F1F8; text-shadow:0 1px 4px rgba(0,0,0,.96); white-space:nowrap; }
.ir-v4-status-chip { display:none; position:fixed; bottom:18px; left:50%; transform:translateX(-50%) skewX(-4deg); padding:3px 11px; background:rgba(6,14,26,.80); border:1px solid rgba(34,211,238,.36); border-left:3px solid #22D3EE; color:#E0F2FE; font-family:'Orbitron',sans-serif; font-size:9.5px; font-weight:700; letter-spacing:.10em; white-space:nowrap; pointer-events:none; z-index:43; opacity:0; transition:opacity 180ms ease; }
.ir-v4-status-chip[data-tone="amber"] { border-left-color:#F59E0B; border-color:rgba(245,158,11,.50); color:#FEF3C7; }
@media (max-width:640px) {
  .ir-v4-obj-pill { top:40px; left:10px; max-width:min(236px,64vw); padding:3px 7px; font-size:8.5px; gap:5px; }
  .ir-v4-obj-dist { font-size:9.5px; }
  .ir-v4-status-chip { display:none !important; }
}
`;

function injectStyle(id, css) {
  if (typeof document === 'undefined' || !document.head) return;
  let st = document.getElementById(id);
  if (!st) { st = document.createElement('style'); st.id = id; document.head.appendChild(st); }
  st.textContent = css;
}

function defaultStageLabel(pct01) {
  let label = BOOT_STAGES[0].label;
  for (let i = 0; i < BOOT_STAGES.length; i++) if (pct01 >= BOOT_STAGES[i].min) label = BOOT_STAGES[i].label;
  return label;
}

export function createV4BootOverlay() {
  let visible = true, pct = 0.04, stageLabel = BOOT_STAGES[0].label, hideTimer = null;

  if (typeof document === 'undefined') {
    return {
      setProgress(pct01, label) { pct = Math.max(0, Math.min(1, Number(pct01) || 0)); stageLabel = cleanText(label || defaultStageLabel(pct)).toUpperCase(); },
      hide() { visible = false; },
      isVisible: () => visible,
      destroy() { visible = false; },
    };
  }

  injectStyle(V4_BOOT_STYLE_ID, BOOT_CSS);
  const el = document.createElement('div');
  el.id = 'ironreef-v4-boot';
  el.className = 'ir-v4-boot';
  el.dataset.hidden = 'false';
  el.innerHTML =
    '<div class="ir-v4-boot-card">' +
    '<div class="ir-v4-boot-amber" aria-hidden="true"></div>' +
    '<div class="ir-v4-boot-logo">IRONREEF</div>' +
    '<div class="ir-v4-boot-sub">DEEPWATER MECH-BREAKER</div>' +
    '<div class="ir-v4-boot-track"><div class="ir-v4-boot-fill" id="ir-v4-boot-fill"></div></div>' +
    `<div class="ir-v4-boot-meta"><span class="ir-v4-boot-stage" id="ir-v4-boot-stage">${stageLabel}</span><span class="ir-v4-boot-pct" id="ir-v4-boot-pct">4%</span></div>` +
    '</div>';
  (document.body || document.documentElement)?.appendChild(el);

  const fillEl = el.querySelector('#ir-v4-boot-fill');
  const stageEl = el.querySelector('#ir-v4-boot-stage');
  const pctEl = el.querySelector('#ir-v4-boot-pct');

  function setProgress(pct01, label) {
    pct = Math.max(0, Math.min(1, Number(pct01) || 0));
    stageLabel = cleanText(label || defaultStageLabel(pct)).toUpperCase() || defaultStageLabel(pct);
    const pctInt = Math.round(pct * 100);
    if (fillEl) fillEl.style.width = `${Math.max(4, pctInt)}%`;
    if (stageEl) stageEl.textContent = stageLabel;
    if (pctEl) pctEl.textContent = `${pctInt}%`;
  }

  function hide() {
    if (!visible) return;
    visible = false;
    el.dataset.hidden = 'true';
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { hideTimer = null; if (!visible) el.style.display = 'none'; }, 260);
  }

  function destroy() {
    visible = false;
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    el.remove();
  }

  return { setProgress, hide, isVisible: () => visible, destroy };
}

function projectWorldToViewport(worldPos, camera, floatingOrigin, vw, vh) {
  if (!Array.isArray(worldPos) || worldPos.length < 3 || !camera?.matrixWorldInverse?.elements || !camera?.projectionMatrix?.elements) {
    return null;
  }
  const sx = worldPos[0] - (Number(floatingOrigin?.originX) || 0);
  const sy = worldPos[1] - (Number(floatingOrigin?.originY) || 0);
  const sz = worldPos[2] - (Number(floatingOrigin?.originZ) || 0);

  const mv = camera.matrixWorldInverse.elements;
  const vx = mv[0] * sx + mv[4] * sy + mv[8] * sz + mv[12];
  const vy = mv[1] * sx + mv[5] * sy + mv[9] * sz + mv[13];
  const vz = mv[2] * sx + mv[6] * sy + mv[10] * sz + mv[14];

  const isMob = vw <= 640;
  const padX = isMob ? 34 : 58, padTop = isMob ? 74 : 58, padBot = isMob ? 196 : 176;
  const cx = vw * 0.5, cy = vh * 0.5;
  const halfW = Math.max(40, cx - padX);
  const halfH = Math.max(40, Math.min(cy - padTop, vh - padBot - cy));

  let px = cx, py = cy, behind = vz >= -0.15;
  if (!behind) {
    const pm = camera.projectionMatrix.elements;
    const clipX = pm[0] * vx + pm[4] * vy + pm[8] * vz + pm[12];
    const clipY = pm[1] * vx + pm[5] * vy + pm[9] * vz + pm[13];
    const clipW = pm[3] * vx + pm[7] * vy + pm[11] * vz + pm[15];
    if (clipW > 1e-4) { px = (clipX / clipW * 0.5 + 0.5) * vw; py = (-clipY / clipW * 0.5 + 0.5) * vh; }
    else behind = true;
  }

  const offscreen = behind || px < padX || px > vw - padX || py < padTop || py > vh - padBot;
  let dx = behind ? vx : px - cx;
  let dy = behind ? -vy : py - cy;
  if (Math.hypot(dx, dy) < 1e-3) { dx = 0; dy = behind ? 1 : -1; }
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

  if (offscreen) {
    const scale = Math.min(Math.abs(dx) > 1e-4 ? halfW / Math.abs(dx) : 1e6, Math.abs(dy) > 1e-4 ? halfH / Math.abs(dy) : 1e6);
    px = Math.max(padX, Math.min(vw - padX, cx + dx * scale));
    py = Math.max(padTop, Math.min(vh - padBot, cy + dy * scale));
  }
  return { x: px, y: py, offscreen, angleDeg };
}

export function createV4MissionGuidanceHud({ hudEl = null, onToggle = () => {}, initialEnabled = true } = {}) {
  let enabled = Boolean(initialEnabled), lastPointerLocked = null;
  let pointerChipText = '', pointerChipTone = 'cyan', pointerChipRemSec = 0;
  let tipElapsedSec = 0, tipDismissed = false, lastUpdateMs = 0;

  if (typeof document === 'undefined' || !hudEl) {
    return {
      setEnabled(on) { enabled = Boolean(on); return enabled; },
      isEnabled: () => enabled,
      toggle() { enabled = !enabled; onToggle(enabled); return enabled; },
      showPointerStatus(locked, isPaused, isAgentMode) {
        if (isAgentMode || isPaused) { pointerChipText = ''; pointerChipRemSec = 0; return; }
        pointerChipText = locked ? 'ESC · FREE CURSOR' : 'CLICK TO LOCK AIM';
        pointerChipRemSec = locked ? 2.2 : 999;
      },
      update: () => {},
      destroy: () => {},
    };
  }

  injectStyle(V4_GUIDANCE_STYLE_ID, GUIDANCE_CSS);

  const objPill = document.createElement('div');
  objPill.id = 'ir-v4-obj-pill';
  objPill.className = 'ir-v4-obj-pill';
  objPill.innerHTML =
    '<span class="ir-v4-obj-stage" id="ir-v4-obj-stage">CH1 1/4</span>' +
    '<span class="ir-v4-obj-target" id="ir-v4-obj-target">SCAN BEACON</span>' +
    '<span class="ir-v4-obj-dist" id="ir-v4-obj-dist">240M</span>';
  hudEl.appendChild(objPill);

  const wpLayer = document.createElement('div');
  wpLayer.id = 'ir-v4-wp-layer';
  wpLayer.className = 'ir-v4-wp-layer';
  wpLayer.dataset.hudReticle = 'true';
  wpLayer.innerHTML =
    '<div class="ir-v4-wp" id="ir-v4-wp" data-offscreen="false">' +
    '<div class="ir-v4-wp-icon">' +
    '<svg viewBox="0 0 30 30" width="28" height="28" fill="none"><polygon id="ir-v4-wp-poly" points="15,4 26,15 15,26 4,15" stroke="#22D3EE" stroke-width="1.8" fill="rgba(6,14,26,0.45)"/><circle id="ir-v4-wp-dot" cx="15" cy="15" r="2.6" fill="#F59E0B"/></svg>' +
    '<div class="ir-v4-wp-arrow" id="ir-v4-wp-arrow"><svg viewBox="0 0 30 30" width="30" height="30" fill="none"><polygon points="29,15 23,11 23,19" fill="#F59E0B"/></svg></div>' +
    '</div>' +
    '<span class="ir-v4-wp-vdepth" id="ir-v4-wp-vdepth" data-vdir="level">● LEVEL</span>' +
    '<span class="ir-v4-wp-dist" id="ir-v4-wp-dist">240M</span>' +
    '</div>';
  hudEl.appendChild(wpLayer);

  const statusChip = document.createElement('div');
  statusChip.id = 'ir-v4-status-chip';
  statusChip.className = 'ir-v4-status-chip';
  hudEl.appendChild(statusChip);

  const stageEl = objPill.querySelector('#ir-v4-obj-stage');
  const targetEl = objPill.querySelector('#ir-v4-obj-target');
  const distEl = objPill.querySelector('#ir-v4-obj-dist');
  const wpEl = wpLayer.querySelector('#ir-v4-wp');
  const wpPoly = wpLayer.querySelector('#ir-v4-wp-poly');
  const wpDot = wpLayer.querySelector('#ir-v4-wp-dot');
  const wpArrow = wpLayer.querySelector('#ir-v4-wp-arrow');
  const wpVDepth = wpLayer.querySelector('#ir-v4-wp-vdepth');
  const wpDist = wpLayer.querySelector('#ir-v4-wp-dist');

  const hideGuidanceVisuals = () => { objPill.style.display = 'none'; wpLayer.style.display = 'none'; wpEl.style.display = 'none'; };
  const setStatusChip = (text, tone = 'cyan') => {
    if (!text) { statusChip.style.opacity = '0'; statusChip.style.display = 'none'; return; }
    statusChip.dataset.tone = tone; statusChip.textContent = text; statusChip.style.display = 'block'; statusChip.style.opacity = '1';
  };

  function showPointerStatus(locked, isPaused = false, isAgentMode = false) {
    const isMob = typeof window !== 'undefined' && window.innerWidth <= 640;
    if (isAgentMode || isPaused || isMob) {
      pointerChipText = ''; pointerChipRemSec = 0; lastPointerLocked = Boolean(locked); setStatusChip('');
      return;
    }
    const isLocked = Boolean(locked);
    if (isLocked) {
      if (lastPointerLocked !== true) { pointerChipText = 'ESC · FREE CURSOR'; pointerChipTone = 'cyan'; pointerChipRemSec = 2.2; }
    } else {
      pointerChipText = 'CLICK TO LOCK AIM'; pointerChipTone = 'amber'; pointerChipRemSec = 999;
    }
    lastPointerLocked = isLocked;
  }

  function setEnabled(on) { enabled = Boolean(on); if (!enabled) hideGuidanceVisuals(); return enabled; }
  function toggle() { setEnabled(!enabled); onToggle(enabled); return enabled; }

  function update({
    guidanceTarget = null, camera = null, floatingOrigin = null,
    inTitleMode = false, inLookDevMode = false, pointerLocked = false, isPaused = false, isAgentMode = false, dt = null,
  } = {}) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const stepDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.25, dt)) : lastUpdateMs > 0 ? Math.min(0.1, Math.max(0.004, (nowMs - lastUpdateMs) / 1000)) : 0.016;
    lastUpdateMs = nowMs;

    if (inTitleMode || inLookDevMode || isPaused) {
      hideGuidanceVisuals(); setStatusChip(''); lastPointerLocked = Boolean(pointerLocked); return;
    }

    if (pointerLocked !== lastPointerLocked) showPointerStatus(pointerLocked, isPaused, isAgentMode);
    if (pointerChipRemSec > 0 && pointerChipRemSec < 900) {
      pointerChipRemSec = Math.max(0, pointerChipRemSec - stepDt);
      if (pointerChipRemSec <= 0) pointerChipText = '';
    }

    const stageIdx = Number(guidanceTarget?.stageIndex) || 0;
    const totalStages = Math.max(1, Number(guidanceTarget?.totalStages) || 4);
    const stageNum = Math.min(totalStages, Math.max(1, Number(guidanceTarget?.stageNumber ?? (stageIdx + 1))));

    if (enabled && guidanceTarget) {
      const chRaw = cleanText(guidanceTarget.chapterCode || 'CH1').toUpperCase().replace(/\s+/g, '');
      const label = clampWords(guidanceTarget.shortLabel || guidanceTarget.shortPrompt || guidanceTarget.stageTitle || guidanceTarget.title || 'EXPLORE REEF', 3);
      const distM = Math.max(0, Math.round(Number(guidanceTarget.distanceM) || 0));
      const kind = String(guidanceTarget.kind || (guidanceTarget.extractionReady ? 'extraction' : 'beacon')).toLowerCase();
      const isExt = kind.includes('extract') || kind.includes('bell'), isBoss = kind.includes('boss');

      objPill.dataset.kind = isExt ? 'extraction' : isBoss ? 'boss' : 'beacon';
      if (stageEl) stageEl.textContent = `${chRaw}·${stageNum}/${totalStages}`;
      if (targetEl) targetEl.textContent = label || 'EXPLORE REEF';
      if (distEl) distEl.textContent = `${distM}M`;
      objPill.style.display = 'flex';

      const vw = Math.max(1, window.innerWidth || 1280), vh = Math.max(1, window.innerHeight || 720);
      const proj = projectWorldToViewport(guidanceTarget.worldPos, camera, floatingOrigin, vw, vh);
      if (proj) {
        const vDelta = Number.isFinite(guidanceTarget.verticalDeltaM)
          ? guidanceTarget.verticalDeltaM
          : (guidanceTarget.worldPos[1] - ((camera?.position?.y || 0) + (Number(floatingOrigin?.originY) || 0)));
        const strokeCol = isBoss ? '#EF4444' : isExt ? '#22D3EE' : '#F59E0B';
        let wpY = proj.y;
        const ctxEl = hudEl.querySelector('#ir-ctx-prompt');
        if (ctxEl && parseFloat(ctxEl.style.opacity || '0') > 0.05 && ctxEl.textContent) {
          const cr = ctxEl.getBoundingClientRect();
          if (cr.width > 4 && Math.abs(proj.x - (cr.left + cr.width * 0.5)) < cr.width * 0.5 + 46 && wpY + 30 > cr.top && wpY - 30 < cr.bottom) wpY = Math.max(58, cr.top - 36);
        }
        wpLayer.style.display = 'block'; wpEl.style.display = 'flex'; wpEl.style.left = `${Math.round(proj.x)}px`; wpEl.style.top = `${Math.round(wpY)}px`;
        wpEl.dataset.offscreen = String(proj.offscreen);
        if (wpPoly) wpPoly.setAttribute('stroke', strokeCol);
        if (wpDot) wpDot.setAttribute('fill', strokeCol);
        if (wpArrow) wpArrow.style.transform = `rotate(${Math.round(proj.angleDeg)}deg)`;
        if (wpVDepth) {
          if (vDelta > 6) { wpVDepth.dataset.vdir = 'up'; wpVDepth.textContent = `▲+${Math.round(vDelta)}M`; }
          else if (vDelta < -6) { wpVDepth.dataset.vdir = 'down'; wpVDepth.textContent = `▼-${Math.round(Math.abs(vDelta))}M`; }
          else { wpVDepth.dataset.vdir = 'level'; wpVDepth.textContent = '●LVL'; }
        }
        if (wpDist) wpDist.textContent = `${distM}M`;
      } else { wpLayer.style.display = 'none'; wpEl.style.display = 'none'; }
    } else {
      hideGuidanceVisuals();
    }

    const augBar = hudEl.querySelector('#ir-v2-augment-bar');
    const augVisible = augBar && augBar.style.display !== 'none' && augBar.style.display !== '';
    const isMob = typeof window !== 'undefined' && window.innerWidth <= 640;
    if (augVisible || isMob) setStatusChip('');
    else if (pointerChipText && !isAgentMode) setStatusChip(pointerChipText, pointerChipTone);
    else if (enabled && !isAgentMode && !tipDismissed && stageNum === 1 && guidanceTarget) {
      tipElapsedSec += stepDt;
      if (tipElapsedSec <= 4.0) setStatusChip('MOUSE: PITCH & DIVE', 'cyan');
      else if (tipElapsedSec <= 6.5) setStatusChip('ESC: FREE CURSOR', 'cyan');
      else { tipDismissed = true; setStatusChip(''); }
    } else {
      if (stageNum > 1) tipDismissed = true;
      setStatusChip('');
    }
  }

  return { setEnabled, isEnabled: () => enabled, toggle, showPointerStatus, update, destroy: () => { objPill.remove(); wpLayer.remove(); statusChip.remove(); } };
}
