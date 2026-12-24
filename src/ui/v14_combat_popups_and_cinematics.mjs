// Ironreef v16.0: Bold Outlined 3D Combat Popups (Cap 14) & Staged Area-Intro Cinematics (<= 350 LOC).
// Mounted inside #hud-safezone, zero emojis, >= 12px text, safe obsidian-cream tokens.

import * as THREE from 'three';
import { svgIcon } from './v16_svg_icons.mjs';

export const V14_CINEMA_STYLE_ID = 'ironreef-v14-combat-cinema-styles';
const POPUP_POOL_SIZE = 32;
const MAX_ACTIVE_POPUPS = 14;
const _proj = new THREE.Vector3();

const V14_CSS = `
.ir-v14-layer { position:absolute; inset:0; pointer-events:none; z-index:48; font-family:'Chakra Petch',system-ui,sans-serif; overflow:hidden; display:none; }
.ir-v14-layer[data-visible="true"] { display:block; }
.ir-v14-dmg { position:absolute; left:0; top:0; transform:translate(-50%,-50%); font-family:'Orbitron',sans-serif; font-weight:900; font-variant-numeric:tabular-nums; white-space:nowrap; pointer-events:none; -webkit-text-stroke:1.4px #060C16; paint-order:stroke fill; text-shadow:0 2px 5px rgba(6,12,22,0.96),0 0 10px rgba(6,12,22,0.85); will-change:transform,opacity; display:none; }
.ir-v14-dmg[data-tone="normal"] { font-size:20px; color:#F2EFE9; }
.ir-v14-dmg[data-tone="crit"] { font-size:28px; color:#FDE047; text-shadow:0 2px 6px rgba(6,12,22,0.98),0 0 16px rgba(245,158,11,0.72); }
.ir-v14-dmg[data-tone="breach"] { font-size:26px; color:#67E8F9; text-shadow:0 2px 6px rgba(6,12,22,0.98),0 0 16px rgba(34,211,238,0.82); }
.ir-v14-dmg[data-tone="parry"] { font-size:26px; color:#FBBF24; text-shadow:0 2px 6px rgba(6,12,22,0.98),0 0 18px rgba(251,191,36,0.88); }
.ir-v14-dmg[data-tone="heal"] { font-size:21px; color:#4ADE80; text-shadow:0 2px 6px rgba(6,12,22,0.98),0 0 14px rgba(74,222,128,0.72); }
.ir-v14-dmg[data-tone="ore"] { font-size:19px; color:#A78BFA; text-shadow:0 2px 6px rgba(6,12,22,0.98),0 0 14px rgba(167,139,250,0.72); }
.ir-v14-dmg[data-tone="loot"] { font-size:19px; color:#F472B6; text-shadow:0 2px 6px rgba(6,12,22,0.98),0 0 14px rgba(244,114,182,0.76); }
.ir-v14-evt-pill { position:absolute; top:144px; left:18px; width:min(310px,28vw); padding:7px 11px; background:rgba(10,16,21,0.92); border:1px solid rgba(34,211,238,0.42); border-left:3px solid #F59E0B; display:none; flex-direction:column; gap:3px; pointer-events:none; box-shadow:0 8px 24px rgba(10,16,21,0.72); }
.ir-v14-evt-pill[data-open="true"] { display:flex; }
.ir-v14-evt-head { display:flex; justify-content:space-between; align-items:center; gap:8px; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.08em; color:#FDE68A; font-variant-numeric:tabular-nums; }
.ir-v14-evt-sub { font-size:12px; color:#E6F0F5; line-height:1.25; }
.ir-v14-evt-bar { height:5px; background:#111B24; border:1px solid rgba(143,167,181,0.34); overflow:hidden; margin-top:2px; }
.ir-v14-evt-fill { height:100%; width:0%; background:linear-gradient(90deg,#F59E0B,#22D3EE); transition:width 140ms linear; }
.ir-v14-cinema { position:fixed; inset:0; pointer-events:none; z-index:76; display:none; }
.ir-v14-cinema[data-open="true"] { display:block; }
body[data-v14-cinema="true"] #hud-safezone > *:not(#ir-v14-combat-layer),body[data-v14-cinema="true"] .ir-hud,body[data-v14-cinema="true"] #ir-hud,body[data-v14-cinema="true"] .ir-skills,body[data-v14-cinema="true"] .ir-vitals,body[data-v14-cinema="true"] .ir-depth-rail,body[data-v14-cinema="true"] .ir-compass,body[data-v14-cinema="true"] .ir-v8-keys,body[data-v14-cinema="true"] #ir-v8-heat-box,body[data-v14-cinema="true"] #ir-v8-diegetic-hud,body[data-v14-cinema="true"] #ir-v12-wayfinding-hud,body[data-v14-cinema="true"] #ir-v14-evt-pill,body[data-v14-cinema="true"] .ir-v12-toast,body[data-v14-cinema="true"] #ir-v12-biome-card { opacity:0 !important; visibility:hidden !important; transition:opacity 180ms ease; pointer-events:none !important; }
.ir-v14-bar-top,.ir-v14-bar-bot { position:absolute; left:0; right:0; height:8vh; max-height:70px; background:#0A1015; transition:transform 260ms cubic-bezier(0.22,1,0.36,1); }
.ir-v14-bar-top { top:0; border-bottom:1px solid rgba(34,211,238,0.32); }
.ir-v14-bar-bot { bottom:0; border-top:1px solid rgba(34,211,238,0.32); display:flex; align-items:center; justify-content:flex-end; padding:0 28px; }
.ir-v14-card { position:absolute; top:10%; left:50%; transform:translateX(-50%); text-align:center; padding:10px 26px; background:linear-gradient(180deg,rgba(10,16,21,0.88),rgba(17,27,36,0.72)); border:1px solid rgba(34,211,238,0.34); clip-path:polygon(12px 0%,calc(100% - 12px) 0%,100% 12px,100% calc(100% - 12px),calc(100% - 12px) 100%,12px 100%,0% calc(100% - 12px),0% 12px); min-width:min(460px,84vw); }
.ir-v14-eye-row { display:inline-flex; align-items:center; justify-content:center; gap:8px; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.20em; color:#67E8F9; }
.ir-v14-title { font-family:'Orbitron',sans-serif; font-size:clamp(22px,2.7vw,34px); font-weight:900; letter-spacing:0.14em; color:#F2EFE9; text-shadow:0 3px 16px rgba(10,16,21,0.96); margin:4px 0; }
.ir-v14-sub { font-size:13px; font-weight:700; letter-spacing:0.06em; color:#FDE68A; }
.ir-v14-skip { pointer-events:auto; background:#111B24; border:1px solid rgba(103,232,249,0.58); color:#BAE6FD; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.10em; padding:6px 14px; cursor:pointer; }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V14_CINEMA_STYLE_ID);
  if (!s) { s = document.createElement('style'); s.id = V14_CINEMA_STYLE_ID; document.head.appendChild(s); }
  s.textContent = V14_CSS;
}

function resolveObjectiveIcon(kind, eyebrow = '') {
  const k = String(kind || eyebrow || '').toLowerCase();
  if (k.includes('hunt') || k.includes('boss') || k.includes('leviathan') || k.includes('kraken')) return 'skull';
  if (k.includes('cave') || k.includes('explore') || k.includes('grotto')) return 'cave';
  if (k.includes('defend') || k.includes('hold') || k.includes('siege')) return 'shield';
  if (k.includes('biome') || k.includes('arrival') || k.includes('rift')) return 'sonar';
  return 'main_star';
}

export function createV14CombatPopupsAndCinematics({ mountEl = null } = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return {
      setVisible: () => {}, spawnPopup: () => {}, triggerCinematic: () => {},
      skipCinematic: () => {}, isCinematicActive: () => false, update: () => {}, destroy: () => {},
    };
  }
  injectStyle();

  const layer = document.createElement('div');
  layer.className = 'ir-v14-layer'; layer.id = 'ir-v14-combat-layer'; layer.dataset.visible = 'false';
  const pool = [];
  for (let i = 0; i < POPUP_POOL_SIZE; i++) {
    const node = document.createElement('div');
    node.className = 'ir-v14-dmg'; node.dataset.tone = 'normal';
    layer.appendChild(node);
    pool.push({ el: node, active: false, age: 0, maxAge: 1.05, worldPos: [0, 0, 0], screenDriftX: 0, screenDriftY: 0 });
  }

  const evtPill = document.createElement('div');
  evtPill.className = 'ir-v14-evt-pill'; evtPill.id = 'ir-v14-evt-pill'; evtPill.dataset.open = 'false';
  evtPill.innerHTML = `<div class="ir-v14-evt-head"><span id="ir-v14-evt-title">WORLD EVENT</span><span id="ir-v14-evt-timer">00:45</span></div><div class="ir-v14-evt-sub" id="ir-v14-evt-sub"></div><div class="ir-v14-evt-bar"><div class="ir-v14-evt-fill" id="ir-v14-evt-fill"></div></div>`;
  layer.appendChild(evtPill);
  mountEl.appendChild(layer);

  const cinema = document.createElement('div');
  cinema.className = 'ir-v14-cinema'; cinema.id = 'ir-v14-cinema'; cinema.dataset.open = 'false';
  cinema.innerHTML = `
    <div class="ir-v14-bar-top"></div>
    <div class="ir-v14-card">
      <div class="ir-v14-eye-row"><span id="ir-v14-c-ico">${svgIcon('main_star', 18)}</span><span id="ir-v14-c-eye">OBJECTIVE</span></div>
      <div class="ir-v14-title" id="ir-v14-c-title"></div>
      <div class="ir-v14-sub" id="ir-v14-c-sub"></div>
    </div>
    <div class="ir-v14-bar-bot"><button class="ir-v14-skip" id="ir-v14-c-skip" type="button">[SPACE] CONTINUE / SKIP</button></div>`;
  document.body.appendChild(cinema);

  const refs = {
    evtTitle: evtPill.querySelector('#ir-v14-evt-title'), evtTimer: evtPill.querySelector('#ir-v14-evt-timer'),
    evtSub: evtPill.querySelector('#ir-v14-evt-sub'), evtFill: evtPill.querySelector('#ir-v14-evt-fill'),
    cIco: cinema.querySelector('#ir-v14-c-ico'), cEye: cinema.querySelector('#ir-v14-c-eye'),
    cTitle: cinema.querySelector('#ir-v14-c-title'), cSub: cinema.querySelector('#ir-v14-c-sub'), cSkip: cinema.querySelector('#ir-v14-c-skip'),
  };

  let cursor = 0, cinemaRemSec = 0, lastEvtKey = '', lastOx = null, lastOy = null, lastOz = null;

  function clearPopups() {
    for (let i = 0; i < POPUP_POOL_SIZE; i++) { pool[i].active = false; pool[i].el.style.display = 'none'; }
  }

  function skipCinematic(ev = null) {
    if (ev) { ev.preventDefault?.(); ev.stopPropagation?.(); }
    cinemaRemSec = 0;
    cinema.dataset.open = 'false';
    if (document.body?.dataset) document.body.dataset.v14Cinema = 'false';
  }
  refs.cSkip?.addEventListener('click', (ev) => skipCinematic(ev));

  const onKeyDown = (ev) => {
    if (cinemaRemSec > 0 && (ev.code === 'Space' || ev.code === 'Escape')) {
      skipCinematic(ev);
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  function spawnPopup({ text = '42', worldPos = [0, -18, 0], tone = 'normal', durationSec = null, oreColor = null } = {}) {
    const slot = pool[cursor];
    cursor = (cursor + 1) % POPUP_POOL_SIZE;
    const isMajor = tone === 'crit' || tone === 'heal' || tone === 'breach' || tone === 'parry';
    const minAge = isMajor ? 1.35 : 1.05;
    slot.active = true;
    slot.age = 0;
    slot.maxAge = Math.max(minAge, Number(durationSec) || minAge);
    slot.worldPos[0] = Number(worldPos?.[0]) || 0;
    slot.worldPos[1] = (Number(worldPos?.[1]) || 0) + 1.65;
    slot.worldPos[2] = Number(worldPos?.[2]) || 0;
    const fanAngle = cursor * 2.39996;
    const rad = 16 + (cursor % 4) * 10;
    slot.screenDriftX = Math.cos(fanAngle) * rad * 1.15;
    slot.screenDriftY = -42 - Math.abs(Math.sin(fanAngle)) * rad * 0.85 - (cursor % 3) * 10;
    const rawTxt = String(text);
    const hasTag = /CRIT|BREACH|STAGGER|PARRY|RIP|RELIC|\+/i.test(rawTxt);
    const prefix = hasTag ? '' : tone === 'crit' ? 'CRIT ' : tone === 'breach' ? 'RIP ' : tone === 'parry' ? 'PARRY ' : '';
    slot.el.textContent = `${prefix}${rawTxt}`;
    slot.el.dataset.tone = tone;
    slot.el.style.color = tone === 'ore' && oreColor ? oreColor : '';
    slot.el.style.display = 'none';
    slot.el.style.opacity = '1';
  }

  function triggerCinematic({ eyebrow = 'OBJECTIVE', title = '', subtitle = '', accentHex = '#F59E0B', durationSec = 2.8, objectiveKind = null } = {}) {
    if (!title) return;
    if (refs.cIco) { refs.cIco.innerHTML = svgIcon(resolveObjectiveIcon(objectiveKind, eyebrow), 18); refs.cIco.style.color = accentHex || '#67E8F9'; }
    if (refs.cEye) { refs.cEye.textContent = eyebrow; refs.cEye.style.color = accentHex || '#67E8F9'; }
    if (refs.cTitle) refs.cTitle.textContent = title;
    if (refs.cSub) refs.cSub.textContent = subtitle;
    cinema.dataset.open = 'true';
    if (document.body?.dataset) document.body.dataset.v14Cinema = 'true';
    cinemaRemSec = durationSec;
  }

  function update({ dt = 0.016, camera = null, floatingOrigin = null, v14Events = null } = {}) {
    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const camX = (camera?.position?.x || 0) + ox, camY = (camera?.position?.y || 0) + oy, camZ = (camera?.position?.z || 0) + oz;
    if (lastOx !== null && Math.hypot(camX - lastOx, camY - lastOy, camZ - lastOz) > 28) clearPopups();
    lastOx = camX; lastOy = camY; lastOz = camZ;

    let anyActive = false;
    for (let i = 0; i < POPUP_POOL_SIZE; i++) { if (pool[i].active) { anyActive = true; break; } }
    if (camera && anyActive) {
      const vw = Math.min(window.innerWidth || 1280, 2560), vh = window.innerHeight || 720;
      const placed = [];
      for (let i = 0; i < POPUP_POOL_SIZE; i++) {
        const s = pool[i];
        if (!s.active) continue;
        s.age += dt;
        if (s.age >= s.maxAge) { s.active = false; s.el.style.display = 'none'; continue; }
        const t = s.age / s.maxAge;
        _proj.set(s.worldPos[0] - ox, s.worldPos[1] - oy + t * 1.9, s.worldPos[2] - oz);
        _proj.project(camera);
        if (_proj.z > 1.0) { s.el.style.display = 'none'; continue; }
        let sx = Math.max(96, Math.min(vw - 96, (_proj.x * 0.5 + 0.5) * vw + s.screenDriftX * (0.35 + t * 0.7)));
        let sy = Math.max(84, Math.min(vh - 124, (-_proj.y * 0.5 + 0.5) * vh + s.screenDriftY * (0.35 + t * 0.7)));
        if (sx > vw - 405 && sy < 190) sy = 196;
        // Keep center aiming reticle unobstructed
        if (Math.abs(sx - vw * 0.5) < 62 && Math.abs(sy - vh * 0.5) < 52) sy = vh * 0.5 - 56;
        for (let pass = 0; pass < 2; pass++) {
          for (let k = 0; k < placed.length; k++) {
            const dx = sx - placed[k][0], dy = sy - placed[k][1];
            if (Math.abs(dx) < 88 && Math.abs(dy) < 28) {
              sy = Math.max(84, placed[k][1] - 30);
              sx = Math.max(96, Math.min(vw - 96, sx + (dx >= 0 ? 34 : -34)));
            }
          }
        }
        if (placed.length >= MAX_ACTIVE_POPUPS) { s.el.style.display = 'none'; continue; }
        placed.push([sx, sy]);
        const isCrit = s.el.dataset.tone === 'crit';
        const scale = isCrit ? (t < 0.16 ? 0.85 + (t / 0.16) * 0.47 : 1.32 - ((t - 0.16) / 0.84) * 0.32) : (t < 0.14 ? 0.78 + (t / 0.14) * 0.30 : 1.08 - t * 0.18);
        const alpha = t < 0.70 ? 1.0 : Math.max(0, 1.0 - (t - 0.70) / 0.30);
        s.el.style.display = 'block';
        s.el.style.transform = `translate3d(${Math.round(sx)}px,${Math.round(sy)}px,0) translate(-50%,-50%) scale(${scale.toFixed(2)})`;
        s.el.style.opacity = alpha.toFixed(2);
      }
    }

    if (cinemaRemSec > 0) {
      cinemaRemSec = Math.max(0, cinemaRemSec - dt);
      if (cinemaRemSec <= 0) skipCinematic();
    }

    let open = false, title = '', timer = '', sub = '', pct = 0, borderHex = '#F59E0B';
    if (v14Events?.riftActive) {
      open = true; title = `ABYSSAL RIFT · FLOOR ${v14Events.riftFloor}`; timer = `${Math.ceil(v14Events.riftTimerSec || 0)}S`;
      sub = `Eliminate Rift Hostiles: ${v14Events.riftKills}/${v14Events.riftGoalKills}`;
      pct = Math.min(100, Math.round(((v14Events.riftKills || 0) / Math.max(1, v14Events.riftGoalKills || 1)) * 100)); borderHex = '#A855F7';
    } else if (v14Events?.activeEvent) {
      const ae = v14Events.activeEvent; open = true; title = ae.title; timer = `${Math.ceil(ae.remainingSec || 0)}S`;
      sub = ae.kind === 'hold_zone' ? `Hold Perimeter: ${Math.floor(ae.progress)}s / ${ae.goal}s` : ae.kind === 'kill_targets' ? `Targets Eliminated: ${ae.progress}/${ae.goal}` : ae.subtitle;
      pct = Math.min(100, Math.round(((ae.progress || 0) / Math.max(1, ae.goal || 1)) * 100)); borderHex = ae.colorHex || '#F59E0B';
    }
    const key = `${open}|${title}|${timer}|${sub}|${pct}`;
    if (key !== lastEvtKey) {
      lastEvtKey = key; evtPill.dataset.open = String(open);
      if (open) {
        evtPill.style.borderLeftColor = borderHex;
        if (refs.evtTitle) { refs.evtTitle.textContent = title; refs.evtTitle.style.color = borderHex; }
        if (refs.evtTimer) refs.evtTimer.textContent = timer;
        if (refs.evtSub) refs.evtSub.textContent = sub;
        if (refs.evtFill) refs.evtFill.style.width = `${pct}%`;
      }
    }
  }

  return {
    setVisible: (vis) => { layer.dataset.visible = String(Boolean(vis)); if (!vis) skipCinematic(); },
    spawnPopup, clearPopups, triggerCinematic, skipCinematic,
    isCinematicActive: () => cinemaRemSec > 0, update,
    destroy: () => { window.removeEventListener('keydown', onKeyDown, true); layer.remove(); cinema.remove(); },
  };
}
