// Ironreef v8.0: Interactive Topographic Bathymetric Sonar Map (<canvas>).
// Samples deterministic sampleSeabedHeight() to draw luminous depth contour bands,
// player heading cone, snapped cable route, fog-of-war POIs, Dive-Bell fast-travel nodes,
// and click-to-pin custom exploration waypoints (Plate 05 design).

import { V8_CABLE_TRAILS, V8_DIVE_BELLS, V8_WORLD_POIS } from '../sim/v8_open_world_campaign.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';

const MAP_BOUNDS = Object.freeze({ minX: -140, maxX: 300, minZ: -440, maxZ: 70 });

export function createV8BathymetricMap({
  onSelectFastTravel = () => {},
  onSetCustomWaypoint = () => {},
  seed = 1337,
} = {}) {
  let canvas = null;
  let ctx = null;
  let terrainCache = null;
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

  function bakeTerrainContours(w, h) {
    if (typeof document === 'undefined') return null;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    const img = octx.createImageData(w, h);
    const data = img.data;
    const step = 1;
    for (let y = 0; y < h; y += step) {
      const wz = MAP_BOUNDS.minZ + (y / h) * (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ);
      for (let x = 0; x < w; x += step) {
        const wx = MAP_BOUNDS.minX + (x / w) * (MAP_BOUNDS.maxX - MAP_BOUNDS.minX);
        const depth = Math.max(0, -sampleSeabedHeight(wx, wz, seed));
        const t = Math.min(1, depth / 480);
        // Deep-ocean cyan-to-navy topographic palette
        let r = Math.round(14 + (1 - t) * 26);
        let g = Math.round(28 + (1 - t) * 96);
        let b = Math.round(54 + (1 - t) * 98);
        // Crisp luminous contour isolines every 30m depth
        const band = depth % 30;
        if (band < 1.8) {
          r += 32;
          g += 74;
          b += 86;
        } else if (depth > 400 && band < 3.0) {
          r += 24;
          g += 28;
          b += 46;
        }
        const idx = (y * w + x) * 4;
        data[idx] = Math.min(255, r);
        data[idx + 1] = Math.min(255, g);
        data[idx + 2] = Math.min(255, b);
        data[idx + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);

    // Subtle latitude/longitude sonar grid
    octx.strokeStyle = 'rgba(34,211,238,0.09)';
    octx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += Math.max(48, Math.round(w / 8))) {
      octx.beginPath(); octx.moveTo(gx, 0); octx.lineTo(gx, h); octx.stroke();
    }
    for (let gy = 0; gy < h; gy += Math.max(48, Math.round(h / 6))) {
      octx.beginPath(); octx.moveTo(0, gy); octx.lineTo(w, gy); octx.stroke();
    }
    return off;
  }

  function render(stateSnapshot = null) {
    if (stateSnapshot) lastState = stateSnapshot;
    if (!canvas || !ctx) return;
    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(2, window.devicePixelRatio || 1)) : 1;
    const w = logicalW;
    const h = logicalH;
    const bakeW = w;
    const bakeH = h;
    if (!terrainCache || cachedW !== bakeW || cachedH !== bakeH) {
      cachedW = bakeW;
      cachedH = bakeH;
      terrainCache = bakeTerrainContours(bakeW, bakeH);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    if (terrainCache) ctx.drawImage(terrainCache, 0, 0, w, h);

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
      ['CORAL SHELF · -25m', -108, -8],
      ['KELP FOREST · -90m', -126, -124],
      ['DREADNOUGHT GRAVEYARD · -185m', 112, -162],
      ['BASALT CANYON · -310m', 194, -278],
      ['HADAL CALDERA · -430m', 98, -412],
    ];
    for (const [label, wx, wz] of biomes) {
      const pt = worldToPx(wx, wz, w, h);
      const tx = Math.max(10, Math.min(w - 230, pt.x));
      const ty = Math.max(22, Math.min(h - 46, pt.y));
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(4,12,24,0.68)';
      ctx.fillRect(tx - 4, ty - 12, tw + 8, 17);
      ctx.fillStyle = 'rgba(226,241,248,0.92)';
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
        ctx.font = '600 10px "Chakra Petch", sans-serif';
        ctx.fillStyle = '#E2F1F8';
        ctx.fillText(poi.name.toUpperCase(), pt.x + 9, pt.y + 3);
      }
    }

    // Dive-Bell fast-travel nodes (high-contrast pill backdrops for XAG legibility)
    for (const bell of Object.values(V8_DIVE_BELLS)) {
      const pt = worldToPx(bell.pos[0], bell.pos[2], w, h);
      const open = unlockedBells.has(bell.id);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = open ? 'rgba(245,158,11,0.28)' : 'rgba(8,18,32,0.85)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = open ? '#F59E0B' : '#94A3B8';
      ctx.stroke();
      ctx.font = '700 11.5px Orbitron, sans-serif';
      const tw = ctx.measureText(bell.label).width;
      const lx = Math.min(w - tw - 18, pt.x + 12);
      const ly = Math.max(20, pt.y - 4);
      ctx.fillStyle = 'rgba(4,12,24,0.88)';
      ctx.fillRect(lx - 5, ly - 12, tw + 10, 17);
      ctx.fillStyle = open ? '#FDE68A' : '#E2E8F0';
      ctx.fillText(bell.label, lx, ly);
    }

    // Compass Rose (top-right) & Depth Legend Scale Bar (bottom-left)
    const cx = w - 38;
    const cy = 38;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(4,12,24,0.72)'; ctx.fill();
    ctx.strokeStyle = 'rgba(34,211,238,0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - 14); ctx.lineTo(cx - 4, cy + 4); ctx.lineTo(cx, cy + 1); ctx.lineTo(cx + 4, cy + 4); ctx.closePath();
    ctx.fillStyle = '#F59E0B'; ctx.fill();
    ctx.font = '700 10px Orbitron, sans-serif'; ctx.fillStyle = '#E2F1F8'; ctx.fillText('N', cx - 4, cy - 23);
    ctx.restore();

    const grad = ctx.createLinearGradient(16, 0, 166, 0);
    grad.addColorStop(0, '#287C98'); grad.addColorStop(0.5, '#19496B'); grad.addColorStop(1, '#0E1C36');
    ctx.fillStyle = 'rgba(4,12,24,0.82)'; ctx.fillRect(10, h - 38, 168, 28);
    ctx.fillStyle = grad; ctx.fillRect(16, h - 29, 150, 7);
    ctx.strokeStyle = 'rgba(34,211,238,0.4)'; ctx.strokeRect(16, h - 29, 150, 7);
    ctx.font = '700 11px Orbitron, sans-serif'; ctx.fillStyle = '#CBD5E1';
    ctx.fillText('0M', 16, h - 13); ctx.fillText('-240M', 72, h - 13); ctx.fillText('-480M', 130, h - 13);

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
      ctx.translate(pp.x - 16, pp.y - 12);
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
    render();
  }

  return { mount, render };
}
