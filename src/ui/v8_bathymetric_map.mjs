// Ironreef v8.0: Interactive Topographic Bathymetric Sonar Map (<canvas>).
// Samples deterministic sampleSeabedHeight() to draw luminous depth contour bands,
// player heading cone, snapped cable route, fog-of-war POIs, Dive-Bell fast-travel nodes,
// and click-to-pin custom exploration waypoints (Plate 05 design).

import { V8_CABLE_TRAILS, V8_DIVE_BELLS, V8_WORLD_POIS } from '../sim/v8_open_world_campaign.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { bakeHillshadedBathymetryCanvas } from './v9_hud_and_map_polish.mjs';

const MAP_BOUNDS = Object.freeze({ minX: -200, maxX: 820, minZ: -1240, maxZ: 120 });

export function createV8BathymetricMap({
  onSelectFastTravel = () => {},
  onSetCustomWaypoint = () => {},
  seed = 1337,
} = {}) {
  let canvas = null;
  let ctx = null;
  let terrainCache = null;
  let cachedSeed = null;
  let cachedW = 0;
  let cachedH = 0;
  let logicalW = 1040;
  let logicalH = 620;
  let lastState = null;

  const worldToPx = (wx, wz, w, h) => ({
    x: ((wx - MAP_BOUNDS.minX) / (MAP_BOUNDS.maxX - MAP_BOUNDS.minX)) * w,
    y: ((wz - MAP_BOUNDS.minZ) / (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ)) * h,
  });

  const pxToWorld = (px, py, w, h) => [
    MAP_BOUNDS.minX + (px / w) * (MAP_BOUNDS.maxX - MAP_BOUNDS.minX),
    MAP_BOUNDS.minZ + (py / h) * (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ),
  ];

  function bakeTerrainContours(activeSeed = seed) {
    return bakeHillshadedBathymetryCanvas(MAP_BOUNDS, activeSeed, 520, 310);
  }

  function render(stateSnapshot = null) {
    if (stateSnapshot) lastState = stateSnapshot;
    if (!canvas || !ctx) return;
    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(2, window.devicePixelRatio || 1)) : 1;
    const w = logicalW;
    const h = logicalH;
    const activeSeed = Number(lastState?.v8Campaign?.seed ?? seed) || 1337;
    if (!terrainCache || cachedSeed !== activeSeed) {
      cachedSeed = activeSeed;
      cachedW = 520;
      cachedH = 310;
      terrainCache = bakeTerrainContours(activeSeed);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    if (terrainCache) ctx.drawImage(terrainCache, 0, 0, w, h);

    // Subtle Carrier IX wreck schematic silhouette over Dreadnought Graveyard
    const wk = worldToPx(62, -196, w, h);
    ctx.save();
    ctx.translate(wk.x, wk.y);
    ctx.rotate(-0.42);
    ctx.strokeStyle = 'rgba(103,232,249,0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-26, -6); ctx.lineTo(18, -7); ctx.lineTo(29, 0); ctx.lineTo(18, 7); ctx.lineTo(-26, 6); ctx.closePath();
    ctx.stroke();
    ctx.strokeRect(-14, -3.5, 16, 7);
    ctx.restore();

    const camp = lastState?.v8Campaign || {};
    const discovered = new Set(camp.discoveredPoiIds || ['poi_dry_dock']);
    const unlockedBells = new Set(camp.unlockedDiveBellIds || ['dry_dock_hub']);

    // Dotted snapped seabed cable route
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    for (const tr of V8_CABLE_TRAILS) {
      ctx.strokeStyle = tr.colorHex === '#22D3EE' ? 'rgba(34,211,238,0.75)' : 'rgba(245,158,11,0.82)';
      ctx.beginPath();
      tr.waypoints.forEach((wp, i) => {
        const pt = worldToPx(wp[0], wp[2], w, h);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
    }
    ctx.restore();

    // Biome labels positioned in clear negative space (zero diamond/trail collisions)
    ctx.font = '700 12px Orbitron, sans-serif';
    ctx.fillStyle = 'rgba(226,241,248,0.92)';
    const biomes = [
      ['CORAL SHELF · -25M', -145, -8],
      ['KELP FOREST · -110M', -160, -145],
      ['DREADNOUGHTS · -260M', 120, -210],
      ['MIDNIGHT CHASM · -550M', 280, -470],
      ['ABYSSAL TRENCH · -1,050M', 340, -640],
      ['HADAL VOID · -1,720M', 420, -820],
    ];
    for (const [label, wx, wz] of biomes) {
      const pt = worldToPx(wx, wz, w, h);
      const tx = Math.max(92, Math.min(w - 255, pt.x));
      const ty = Math.max(24, Math.min(h - 46, pt.y));
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(4,12,24,0.46)';
      ctx.fillRect(tx - 6, ty - 13, tw + 12, 18);
      ctx.strokeStyle = 'rgba(103,232,249,0.30)';
      ctx.lineWidth = 1;
      ctx.strokeRect(tx - 6, ty - 13, tw + 12, 18);
      ctx.fillStyle = 'rgba(242,239,233,0.95)';
      ctx.fillText(label, tx, ty);
    }

    // POIs (diamonds; undiscovered faint dashed sonar contacts)
    for (const poi of V8_WORLD_POIS) {
      const pt = worldToPx(poi.pos[0], poi.pos[2], w, h);
      const found = discovered.has(poi.id);
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = found ? (poi.kind === 'boss_arena' ? '#F43F5E' : '#22D3EE') : 'rgba(148,163,184,0.35)';
      ctx.strokeStyle = found ? '#F8FAFC' : 'rgba(148,163,184,0.75)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.strokeRect(-4.5, -4.5, 9, 9);
      ctx.restore();
      if (found && poi.id !== 'poi_dry_dock') {
        ctx.font = '600 12px "Chakra Petch", sans-serif';
        ctx.fillStyle = '#E2F1F8';
        ctx.fillText(poi.name.toUpperCase(), pt.x + 10, pt.y + 4);
      }
    }

    // Dive-Bell fast-travel nodes (translucent chamfered pills >= 12px for XAG legibility)
    for (const bell of Object.values(V8_DIVE_BELLS)) {
      const pt = worldToPx(bell.pos[0], bell.pos[2], w, h);
      const open = unlockedBells.has(bell.id);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = open ? 'rgba(245,158,11,0.28)' : 'rgba(8,18,32,0.72)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = open ? '#F59E0B' : '#94A3B8';
      ctx.stroke();
      ctx.font = '700 12px Orbitron, sans-serif';
      const tw = ctx.measureText(bell.label).width;
      const lx = Math.min(w - tw - 20, pt.x + 12);
      const ly = Math.max(22, pt.y - 3);
      ctx.fillStyle = 'rgba(4,12,24,0.68)';
      ctx.fillRect(lx - 6, ly - 13, tw + 12, 19);
      ctx.fillStyle = open ? '#FDE68A' : '#E2E8F0';
      ctx.fillText(bell.label, lx, ly);
    }

    // Vertical Left-Edge Depth Scale Bar (0M..-1800M color-ramp legend)
    ctx.save();
    const sTop = 52;
    const sH = Math.max(176, h - 110);
    const sGrad = ctx.createLinearGradient(0, sTop, 0, sTop + sH);
    sGrad.addColorStop(0, '#38BDF8'); sGrad.addColorStop(0.35, '#0EA5E9'); sGrad.addColorStop(0.7, '#1E3A8A'); sGrad.addColorStop(1, '#312E81');
    ctx.fillStyle = 'rgba(4,12,24,0.74)'; ctx.fillRect(8, sTop - 28, 86, sH + 42);
    ctx.font = '700 8px Orbitron, sans-serif';
    ctx.fillStyle = 'rgba(186,230,253,0.92)';
    ctx.fillText('DEPTH SCALE', 13, sTop - 15);
    ctx.fillStyle = sGrad; ctx.fillRect(14, sTop, 6, sH);
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#E2F1F8';
    for (let dm = 0; dm <= 1800; dm += 360) {
      const yy = sTop + (dm / 1800) * sH;
      ctx.fillStyle = 'rgba(226,241,248,0.65)';
      ctx.fillRect(20, yy - 0.5, 3, 1.5);
      ctx.fillStyle = '#E2F1F8';
      ctx.fillText(dm === 0 ? '0M' : `-${dm}M`, 30, yy + 4);
    }
    const ratedM = Math.max(100, Math.round(Number(lastState?.player?.effectiveRatedDepthM ?? lastState?.player?._openWorldRatedDepthM) || 350));
    const rY = sTop + (Math.min(1800, ratedM) / 1800) * sH;
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(11, rY - 1, 14, 2.5);
    ctx.font = '800 10px Orbitron, sans-serif';
    ctx.fillStyle = '#FDE68A';
    ctx.fillText(`MAX -${ratedM}M`, 28, Math.min(sTop + sH + 8, rY - 4));
    ctx.restore();

    // Compass Rose (top-right)
    const cx = w - 38;
    const cy = 42;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(4,12,24,0.66)'; ctx.fill();
    ctx.strokeStyle = 'rgba(34,211,238,0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - 14); ctx.lineTo(cx - 4, cy + 4); ctx.lineTo(cx, cy + 1); ctx.lineTo(cx + 4, cy + 4); ctx.closePath();
    ctx.fillStyle = '#F59E0B'; ctx.fill();
    ctx.font = '700 12px Orbitron, sans-serif'; ctx.fillStyle = '#E2F1F8'; ctx.fillText('N', cx - 5, cy - 23);
    ctx.restore();

    // Custom pinned exploration waypoint
    if (Array.isArray(camp.customWaypoint)) {
      const wp = worldToPx(camp.customWaypoint[0], camp.customWaypoint[2], w, h);
      ctx.beginPath();
      ctx.arc(wp.x, wp.y, 9, 0, Math.PI * 2);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#F59E0B';
      ctx.font = '700 11px Orbitron, sans-serif';
      ctx.fillText('CUSTOM PIN', wp.x + 12, wp.y + 3);
    }

    // Player heading cone
    const lp = lastState?.player;
    if (lp?.pos) {
      const pp = worldToPx(lp.pos[0], lp.pos[2], w, h);
      const yaw = Number(lp.yaw) || 0;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const ang = Math.atan2(fz, fx);
      ctx.save();
      ctx.translate(pp.x, pp.y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 34, -0.45, 0.45);
      ctx.closePath();
      ctx.fillStyle = 'rgba(34,211,238,0.22)';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5, -5);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.restore();
    }
  }

  function mount(containerEl) {
    if (typeof document === 'undefined' || !containerEl) return;
    containerEl.innerHTML = '';
    canvas = document.createElement('canvas');
    const rect = containerEl.getBoundingClientRect();
    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(2, window.devicePixelRatio || 1)) : 1;
    logicalW = Math.max(1040, Math.round(rect.width || 1180));
    logicalH = Math.max(620, Math.round(rect.height || 760));
    canvas.width = Math.round(logicalW * dpr);
    canvas.height = Math.round(logicalH * dpr);
    canvas.style.cssText = 'width:100%;height:100%;display:block;cursor:crosshair;border:1px solid rgba(34,211,238,0.34);border-radius:2px;';
    containerEl.appendChild(canvas);
    ctx = canvas.getContext('2d');
    canvas.addEventListener('click', (ev) => {
      const r = canvas.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / Math.max(1, r.width)) * logicalW;
      const py = ((ev.clientY - r.top) / Math.max(1, r.height)) * logicalH;
      const unlockedBells = new Set(lastState?.v8Campaign?.unlockedDiveBellIds || ['dry_dock_hub']);
      for (const bell of Object.values(V8_DIVE_BELLS)) {
        const bp = worldToPx(bell.pos[0], bell.pos[2], logicalW, logicalH);
        if (Math.hypot(bp.x - px, bp.y - py) <= 18 && unlockedBells.has(bell.id)) {
          onSelectFastTravel(bell.id);
          return;
        }
      }
      const [wx, wz] = pxToWorld(px, py, logicalW, logicalH);
      const wy = sampleSeabedHeight(wx, wz, seed) + 4.0;
      onSetCustomWaypoint([Math.round(wx), Math.round(wy), Math.round(wz)]);
      render();
    });
    canvas.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      onSetCustomWaypoint(null);
      render();
    });
    canvas.setAttribute('tabindex', '0');
    canvas.setAttribute('aria-label', 'Bathymetric sonar map. Click to pin waypoint, right-click to clear.');
    render();
  }

  return { mount, render };
}
