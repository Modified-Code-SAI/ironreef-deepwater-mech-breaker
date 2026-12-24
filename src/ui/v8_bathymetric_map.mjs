// Ironreef v16.0: Interactive 60 FPS Pan-and-Zoom Sonar Map with Progressive LOD (<= 350 LOC).
// Zoom 1.0x..6.0x, click-drag pan, 8 Dive-Bells, pulsing Player & Main Goal beacons, async hillshade.

import { V8_CABLE_TRAILS, V8_WORLD_POIS } from '../sim/v8_open_world_campaign.mjs';
import { V12_SIDE_QUESTS, getQuestWorldPos } from '../sim/v12_wayfinding_and_quests.mjs';
import { V13_ALL_DIVE_BELLS, V13_APEX_HUNTS, V13_EXTRA_POIS, getApexHuntWorldPos } from '../sim/v13_sovereign_campaign.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { bakeHillshadedBathymetryCanvasAsync } from './v9_hud_and_map_polish.mjs';
import { svgIcon } from './v16_svg_icons.mjs';

const BOUNDS = Object.freeze({ minX: -200, maxX: 820, minZ: -1240, maxZ: 120 });
const SPAN_X = BOUNDS.maxX - BOUNDS.minX, SPAN_Z = BOUNDS.maxZ - BOUNDS.minZ;
const CAVE_SITES = [[48, -68, 'CORAL GROTTO'], [-42, -168, 'KELP CAVERN'], [142, -328, 'SHEAR ARCH'], [310, -540, 'BASALT VAULT'], [470, -760, 'TRENCH FISSURE'], [670, -1080, 'HADAL RIFT']];
const MINERAL_VEINS = [[28, -54, '#F472B6'], [94, -88, '#F472B6'], [-22, -142, '#F472B6'], [164, -295, '#38BDF8'], [265, -430, '#38BDF8'], [382, -590, '#38BDF8'], [495, -820, '#A78BFA'], [612, -985, '#A78BFA'], [742, -1140, '#A78BFA']];
const BIOMES = [['CORAL SHELF · -25M', 350, -95], ['KELP FOREST · -110M', -115, -345], ['DREADNOUGHTS · -260M', 290, -252], ['MIDNIGHT CHASM · -550M', 300, -470], ['ABYSSAL TRENCH · -1,050M', 355, -640], ['HADAL VOID · -1,720M', 220, -900]];

function placePill(cands, tw, th, boxes, minX, maxX, minY, maxY) {
  const hits = (b) => boxes.some((o) => !(b.right < o.left - 3 || b.left > o.right + 3 || b.bottom < o.top - 3 || b.top > o.bottom + 3));
  for (const [cx, cy] of cands) {
    const x = Math.max(minX, Math.min(maxX - tw, cx)), y = Math.max(minY, Math.min(maxY, cy));
    const b = { left: x - 6, right: x + tw + 6, top: y - th + 5, bottom: y + 5 };
    if (!hits(b)) { boxes.push(b); return { x, y }; }
  }
  const x = Math.max(minX, Math.min(maxX - tw, cands[0][0])), y = Math.max(minY, Math.min(maxY, cands[0][1]));
  boxes.push({ left: x - 6, right: x + tw + 6, top: y - th + 5, bottom: y + 5 });
  return { x, y };
}

export function createV8BathymetricMap({ onSelectFastTravel = () => {}, onSetCustomWaypoint = () => {}, seed = 1337 } = {}) {
  let hostEl = null, canvas = null, ctx = null, terrainCache = null, cachedSeed = null, bakingSeed = null;
  let logicalW = 1040, logicalH = 620, lastState = null, rafId = 0, lastRenderMs = 0, zoomHudEl = null, hoverHudEl = null;
  let zoom = 1.0, panX = 0.5, panZ = 0.5, dragMoved = false, dragging = false, dragSX = 0, dragSY = 0, startPX = 0.5, startPZ = 0.5;
  let contourCacheKey = '', contourOffsets = null;

  const clampPan = () => {
    const h = 0.5 / zoom;
    panX = zoom <= 1.01 ? 0.5 : Math.max(h, Math.min(1 - h, panX));
    panZ = zoom <= 1.01 ? 0.5 : Math.max(h, Math.min(1 - h, panZ));
  };
  const worldToPx = (wx, wz) => ({ x: (((wx - BOUNDS.minX) / SPAN_X - panX) * zoom + 0.5) * logicalW, y: (((wz - BOUNDS.minZ) / SPAN_Z - panZ) * zoom + 0.5) * logicalH });
  const pxToWorld = (px, py) => [BOUNDS.minX + ((px / logicalW - 0.5) / zoom + panX) * SPAN_X, BOUNDS.minZ + ((py / logicalH - 0.5) / zoom + panZ) * SPAN_Z];
  const updateToolbar = () => { if (zoomHudEl) zoomHudEl.textContent = `${zoom.toFixed(1)}X`; };
  const focusWorld = (wx, wz, z = 2.6) => { zoom = Math.max(1, Math.min(6, z)); panX = (wx - BOUNDS.minX) / SPAN_X; panZ = (wz - BOUNDS.minZ) / SPAN_Z; clampPan(); updateToolbar(); };

  function ensureTerrainAsync(activeSeed) {
    if ((terrainCache && cachedSeed === activeSeed) || bakingSeed === activeSeed) return;
    bakingSeed = activeSeed;
    bakeHillshadedBathymetryCanvasAsync(BOUNDS, activeSeed, 240, 144, { rowsPerSlice: 16 })
      .then((c) => {
        if (bakingSeed !== activeSeed) return;
        terrainCache = c; cachedSeed = activeSeed; bakingSeed = null;
        if (canvas && ctx) render();
      })
      .catch(() => { if (bakingSeed === activeSeed) bakingSeed = null; });
  }

  function render(stateSnapshot = null, nowMs = Date.now()) {
    if (stateSnapshot) lastState = stateSnapshot;
    if (!canvas || !ctx) return;
    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(2, window.devicePixelRatio || 1)) : 1;
    const w = logicalW, h = logicalH, activeSeed = Number(lastState?.v8Campaign?.seed ?? seed) || 1337;
    ensureTerrainAsync(activeSeed);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0A1015'; ctx.fillRect(0, 0, w, h);
    if (terrainCache) {
      const sx = Math.max(0, (panX - 0.5 / zoom) * terrainCache.width), sy = Math.max(0, (panZ - 0.5 / zoom) * terrainCache.height);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(terrainCache, sx, sy, terrainCache.width / zoom, terrainCache.height / zoom, 0, 0, w, h);
    }

    const camp = lastState?.v8Campaign || {}, v13 = lastState?.v13Campaign || {};
    const discovered = new Set([...(camp.discoveredPoiIds || ['poi_dry_dock']), ...(v13.discoveredExtraPoiIds || [])]);
    const unlockedBells = new Set([...(camp.unlockedDiveBellIds || ['dry_dock_hub']), ...(v13.unlockedExtraBells || [])]);

    if (zoom >= 2.8) {
      ctx.save(); ctx.strokeStyle = 'rgba(103,232,249,0.16)'; ctx.lineWidth = 1;
      const cKey = `${activeSeed}:${zoom.toFixed(2)}:${panX.toFixed(3)}:${panZ.toFixed(3)}:${w}:${h}`;
      if (cKey !== contourCacheKey || !contourOffsets) {
        contourCacheKey = cKey;
        const rows = [];
        for (let py = 20; py < h - 20; py += 44) {
          const row = [];
          for (let px = 110; px < w - 10; px += 22) {
            const [wx, wz] = pxToWorld(px, py);
            row.push(((Math.max(0, -sampleSeabedHeight(wx, wz, activeSeed)) % 20) - 10) * 0.45);
          }
          rows.push(row);
        }
        contourOffsets = rows;
      }
      for (let ri = 0, py = 20; py < h - 20 && ri < contourOffsets.length; ri++, py += 44) {
        const row = contourOffsets[ri];
        ctx.beginPath();
        for (let ci = 0, px = 110; px < w - 10 && ci < row.length; ci++, px += 22) {
          if (px === 110) ctx.moveTo(px, py + row[ci]); else ctx.lineTo(px, py + row[ci]);
        }
        ctx.stroke();
      }
      const veins = Array.isArray(lastState?.mineralNodes) && lastState.mineralNodes.length
        ? lastState.mineralNodes.map((m) => [m.pos[0], m.pos[2], m.kind === 'hadal_voidcrystal' ? '#A78BFA' : m.kind === 'abyssal_cobalt' ? '#38BDF8' : '#F472B6']) : MINERAL_VEINS;
      for (const [vx, vz, col] of veins) {
        const pt = worldToPx(vx, vz);
        if (pt.x < 100 || pt.x > w || pt.y < 0 || pt.y > h) continue;
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = col; ctx.fillRect(-3.5, -3.5, 7, 7); ctx.strokeStyle = '#E6F0F5'; ctx.lineWidth = 1; ctx.strokeRect(-3.5, -3.5, 7, 7); ctx.restore();
      }
      for (const mg of (lastState?.enemies || []).filter((e) => e?.alive && (e.isElite || String(e.archetype || '').includes('leviathan') || String(e.archetype || '').includes('kraken')))) {
        const pt = worldToPx(mg.pos[0], mg.pos[2]);
        ctx.strokeStyle = '#F43F5E'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(pt.x, pt.y, 7 + Math.sin(nowMs * 0.006) * 2, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save(); ctx.setLineDash([6, 5]); ctx.lineWidth = 2;
    for (const tr of V8_CABLE_TRAILS) {
      ctx.strokeStyle = tr.colorHex === '#22D3EE' ? 'rgba(34,211,238,0.72)' : 'rgba(245,158,11,0.78)';
      ctx.beginPath(); tr.waypoints.forEach((wp, i) => { const pt = worldToPx(wp[0], wp[2]); if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y); }); ctx.stroke();
    }
    ctx.restore();

    const placedBoxes = [{ left: 0, right: 112, top: 0, bottom: h }, { left: w - 180, right: w, top: 0, bottom: 86 }, { left: 108, right: 720, top: h - 42, bottom: h }];
    const lp = lastState?.player, pp = lp?.pos ? worldToPx(lp.pos[0], lp.pos[2]) : null;
    if (pp) placedBoxes.push({ left: pp.x - 28, right: pp.x + 28, top: pp.y - 24, bottom: pp.y + 24 });

    ctx.font = '700 12px Orbitron, sans-serif';
    for (const [label, wx, wz] of BIOMES) {
      const pt = worldToPx(wx, wz);
      if (pt.x < 105 || pt.x > w - 20 || pt.y < 20 || pt.y > h - 45) continue;
      const tw = ctx.measureText(label).width, p = placePill([[pt.x, pt.y], [pt.x - tw * 0.5, pt.y - 22]], tw, 18, placedBoxes, 118, w - 18, 24, h - 48);
      ctx.fillStyle = 'rgba(10,16,21,0.76)'; ctx.fillRect(p.x - 6, p.y - 13, tw + 12, 18);
      ctx.strokeStyle = 'rgba(103,232,249,0.34)'; ctx.lineWidth = 1; ctx.strokeRect(p.x - 6, p.y - 13, tw + 12, 18);
      ctx.fillStyle = '#E6F0F5'; ctx.fillText(label, p.x, p.y);
    }

    if (zoom >= 1.6) {
      const wk = worldToPx(62, -196);
      ctx.save(); ctx.translate(wk.x, wk.y); ctx.rotate(-0.42); ctx.strokeStyle = 'rgba(103,232,249,0.48)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-26, -6); ctx.lineTo(18, -7); ctx.lineTo(29, 0); ctx.lineTo(18, 7); ctx.lineTo(-26, 6); ctx.closePath(); ctx.stroke(); ctx.restore();
      const caves = Array.isArray(lastState?.caves) && lastState.caves.length ? lastState.caves.map((c) => [c.pos[0], c.pos[2], c.label || 'CAVE']) : CAVE_SITES;
      for (const [cx0, cz0, cname] of caves) {
        const pt = worldToPx(cx0, cz0);
        if (pt.x < 100 || pt.x > w || pt.y < 10 || pt.y > h - 36) continue;
        ctx.save(); ctx.strokeStyle = '#5EEAD4'; ctx.fillStyle = 'rgba(17,27,36,0.88)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(pt.x, pt.y + 3, 7, Math.PI, 0); ctx.lineTo(pt.x + 7, pt.y + 6); ctx.lineTo(pt.x - 7, pt.y + 6); ctx.closePath(); ctx.fill(); ctx.stroke();
        if (zoom >= 2.2) { ctx.font = '600 12px "Chakra Petch", sans-serif'; ctx.fillStyle = '#5EEAD4'; ctx.fillText(cname, pt.x + 11, pt.y + 4); }
        ctx.restore();
      }
      for (const poi of [...V8_WORLD_POIS, ...V13_EXTRA_POIS]) {
        const pt = worldToPx(poi.pos[0], poi.pos[2]), found = discovered.has(poi.id);
        if (pt.x < 105 || pt.x > w || pt.y < 10 || pt.y > h - 36) continue;
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = found ? (poi.kind === 'boss_arena' ? '#F43F5E' : '#22D3EE') : 'rgba(143,167,181,0.34)';
        ctx.strokeStyle = found ? '#E6F0F5' : 'rgba(143,167,181,0.75)'; ctx.lineWidth = 1.4; ctx.fillRect(-4, -4, 8, 8); ctx.strokeRect(-4, -4, 8, 8); ctx.restore();
        if (found && poi.id !== 'poi_dry_dock') {
          ctx.font = '600 12px "Chakra Petch", sans-serif';
          const lbl = poi.name.toUpperCase(), tw = ctx.measureText(lbl).width, p = placePill([[pt.x + 14, pt.y + 4], [pt.x - tw - 14, pt.y + 4]], tw, 17, placedBoxes, 118, w - 18, 22, h - 48);
          ctx.fillStyle = 'rgba(10,16,21,0.78)'; ctx.fillRect(p.x - 4, p.y - 12, tw + 8, 16); ctx.fillStyle = '#E6F0F5'; ctx.fillText(lbl, p.x, p.y);
        }
      }
      const doneQ = new Set(lastState?.v12Quests?.completedQuestIds || []);
      for (const q of V12_SIDE_QUESTS) {
        const qp = getQuestWorldPos(q, activeSeed), pt = worldToPx(qp[0], qp[2]), tr = lastState?.v12Quests?.trackedQuestId === q.id, done = doneQ.has(q.id);
        if (pt.x < 105 || pt.x > w || pt.y < 10 || pt.y > h - 36) continue;
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.beginPath();
        for (let s = 0; s < 6; s++) { const a = (s / 6) * Math.PI * 2 - Math.PI / 2; ctx[s ? 'lineTo' : 'moveTo'](Math.cos(a) * 8, Math.sin(a) * 8); }
        ctx.closePath(); ctx.fillStyle = done ? 'rgba(94,234,212,0.28)' : 'rgba(13,10,18,0.86)'; ctx.fill();
        ctx.strokeStyle = done ? '#5EEAD4' : '#2DD4BF'; ctx.lineWidth = tr ? 2.4 : 1.6; ctx.stroke(); ctx.restore();
      }
      const doneH = new Set(v13.completedHuntIds || []);
      for (const hnt of V13_APEX_HUNTS) {
        if (doneH.has(hnt.id)) continue;
        const hp = getApexHuntWorldPos(hnt, activeSeed), pt = worldToPx(hp[0], hp[2]);
        ctx.save(); ctx.strokeStyle = '#F43F5E'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
    }

    for (const bell of Object.values(V13_ALL_DIVE_BELLS)) {
      const pt = worldToPx(bell.pos[0], bell.pos[2]), open = unlockedBells.has(bell.id);
      if (pt.x < 100 || pt.x > w || pt.y < 10 || pt.y > h - 36) continue;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = open ? 'rgba(245,158,11,0.30)' : 'rgba(10,16,21,0.82)'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = open ? '#F59E0B' : '#8FA7B5'; ctx.stroke();
      ctx.font = '700 12px Orbitron, sans-serif';
      const tw = ctx.measureText(bell.label).width, p = placePill([[pt.x + 14, pt.y + 4], [pt.x - tw - 14, pt.y + 4]], tw, 18, placedBoxes, 118, w - 18, 22, h - 48);
      ctx.fillStyle = 'rgba(10,16,21,0.84)'; ctx.fillRect(p.x - 5, p.y - 12, tw + 10, 17); ctx.fillStyle = open ? '#FDE68A' : '#E6F0F5'; ctx.fillText(bell.label, p.x, p.y);
    }

    const wp = lastState?.activeWaypoint;
    if (wp?.worldPos) {
      const gp = worldToPx(wp.worldPos[0], wp.worldPos[2]);
      if (pp) {
        ctx.save(); ctx.setLineDash([9, 7]); ctx.lineDashOffset = -(nowMs * 0.03) % 16; ctx.lineWidth = 2.6; ctx.strokeStyle = wp.accentHex || '#F59E0B';
        ctx.beginPath(); ctx.moveTo(pp.x, pp.y); ctx.lineTo(gp.x, gp.y); ctx.stroke(); ctx.restore();
      }
      ctx.save(); ctx.translate(gp.x, gp.y);
      ctx.beginPath(); ctx.arc(0, 0, 14 + Math.sin(nowMs * 0.006) * 4, 0, Math.PI * 2); ctx.strokeStyle = wp.accentHex || '#F59E0B'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 === 0 ? 9 : 4, a = (i / 10) * Math.PI * 2 - Math.PI / 2; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      ctx.closePath(); ctx.fillStyle = '#FDE047'; ctx.fill();
      ctx.font = '800 12px Orbitron, sans-serif'; ctx.fillStyle = 'rgba(10,16,21,0.92)'; ctx.fillRect(13, -18, 88, 18);
      ctx.strokeStyle = '#F59E0B'; ctx.lineWidth = 1.2; ctx.strokeRect(13, -18, 88, 18); ctx.fillStyle = '#FDE68A'; ctx.fillText('MAIN GOAL', 18, -5); ctx.restore();
    }

    if (pp && lp?.pos) {
      const yaw = Number(lp.yaw) || 0, ang = Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
      ctx.save(); ctx.translate(pp.x, pp.y);
      ctx.beginPath(); ctx.arc(0, 0, 13 + Math.sin(nowMs * 0.007) * 3.5, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(34,211,238,0.82)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.save(); ctx.rotate(ang);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 34, -0.45, 0.45); ctx.closePath(); ctx.fillStyle = 'rgba(34,211,238,0.24)'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -6); ctx.lineTo(-3, 0); ctx.lineTo(-6, 6); ctx.closePath();
      ctx.fillStyle = '#F2EFE9'; ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 1.4; ctx.fill(); ctx.stroke(); ctx.restore();
      ctx.font = '800 12px Orbitron, sans-serif'; ctx.fillStyle = 'rgba(10,16,21,0.92)'; ctx.fillRect(-18, -28, 36, 16);
      ctx.fillStyle = '#67E8F9'; ctx.fillText('YOU', -13, -16); ctx.restore();
    }

    if (Array.isArray(camp.customWaypoint)) {
      const cw = worldToPx(camp.customWaypoint[0], camp.customWaypoint[2]);
      ctx.beginPath(); ctx.arc(cw.x, cw.y, 9, 0, Math.PI * 2); ctx.strokeStyle = '#F59E0B'; ctx.lineWidth = 2; ctx.stroke();
      ctx.font = '700 12px Orbitron, sans-serif'; ctx.fillStyle = '#F59E0B'; ctx.fillText('PIN', cw.x + 12, cw.y + 4);
    }

    ctx.save();
    const sTop = 48, sH = Math.max(176, h - 106), sGrad = ctx.createLinearGradient(0, sTop, 0, sTop + sH);
    sGrad.addColorStop(0, '#312E81'); sGrad.addColorStop(0.5, '#0EA5E9'); sGrad.addColorStop(1, '#38BDF8');
    ctx.fillStyle = 'rgba(10,16,21,0.84)'; ctx.fillRect(6, sTop - 26, 102, sH + 38);
    ctx.font = '700 12px Orbitron, sans-serif'; ctx.fillStyle = '#BAE6FD'; ctx.fillText('DEPTH KEY', 14, sTop - 9);
    ctx.fillStyle = sGrad; ctx.fillRect(14, sTop, 6, sH);
    const ratedM = Math.max(100, Math.round(Number(lp?.effectiveRatedDepthM ?? lp?._openWorldRatedDepthM) || 350));
    const rY = sTop + sH - (Math.min(1800, ratedM) / 1800) * sH;
    ctx.fillStyle = '#F59E0B'; ctx.fillRect(11, rY - 1, 14, 2.5);
    ctx.fillStyle = '#FDE68A'; ctx.fillText(`MAX -${ratedM}M`, 28, Math.max(sTop + 8, Math.min(sTop + sH + 4, rY + 4)));
    const lx = 116, ly = h - 34;
    ctx.fillStyle = 'rgba(10,16,21,0.88)'; ctx.fillRect(lx, ly, Math.min(600, w - lx - 12), 26);
    ctx.strokeStyle = 'rgba(34,211,238,0.34)'; ctx.strokeRect(lx, ly, Math.min(600, w - lx - 12), 26);
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    let cx = lx + 12;
    for (const [col, lbl] of [['#F59E0B', 'GOAL'], ['#2DD4BF', 'OPTIONAL'], ['#22D3EE', 'POI'], ['#F43F5E', 'BOSS'], ['#F2EFE9', 'YOU']]) {
      ctx.fillStyle = col; ctx.fillRect(cx, ly + 8, 9, 9); ctx.fillStyle = '#E6F0F5'; ctx.fillText(lbl, cx + 14, ly + 17); cx += ctx.measureText(lbl).width + 28;
    }
    ctx.restore();
  }

  function startLoop() {
    if (rafId || typeof requestAnimationFrame !== 'function') return;
    const tick = (now) => {
      if (!canvas || !canvas.isConnected || !hostEl?.offsetParent) { rafId = 0; return; }
      if (dragging || now - lastRenderMs >= 100) { lastRenderMs = now; render(null, now); }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }
  function stopLoop() { if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId); rafId = 0; }

  function mount(containerEl) {
    if (typeof document === 'undefined' || !containerEl) return;
    stopLoop(); hostEl = containerEl; containerEl.innerHTML = ''; containerEl.style.position = 'relative';
    canvas = document.createElement('canvas');
    const rect = containerEl.getBoundingClientRect(), dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(2, window.devicePixelRatio || 1)) : 1;
    logicalW = Math.max(1040, Math.round(rect.width || 1180)); logicalH = Math.max(620, Math.round(rect.height || 760));
    canvas.width = Math.round(logicalW * dpr); canvas.height = Math.round(logicalH * dpr);
    canvas.style.cssText = 'width:100%;height:100%;display:block;cursor:grab;border:1px solid rgba(34,211,238,0.34);';
    canvas.setAttribute('tabindex', '0');
    canvas.setAttribute('aria-label', 'Interactive sonar map. Scroll to zoom, drag to pan, click to pin waypoint.');
    containerEl.appendChild(canvas); ctx = canvas.getContext('2d');

    const bar = document.createElement('div');
    bar.style.cssText = 'position:absolute;top:10px;right:12px;display:flex;gap:5px;align-items:center;z-index:4;';
    bar.innerHTML = `<span id="ir-v16-map-zoom" style="padding:4px 8px;background:rgba(10,16,21,0.9);border:1px solid rgba(34,211,238,0.4);font-family:Orbitron,sans-serif;font-size:12px;color:#67E8F9;font-variant-numeric:tabular-nums;">1.0X</span>
      <button class="ir-v8-bell-btn" data-mz="in" type="button" title="Zoom In">${svgIcon('zoom_in', 15)}</button>
      <button class="ir-v8-bell-btn" data-mz="out" type="button" title="Zoom Out">${svgIcon('zoom_out', 15)}</button>
      <button class="ir-v8-bell-btn" data-mz="fit" type="button">FIT ALL</button>
      <button class="ir-v8-bell-btn" data-mz="me" type="button">${svgIcon('recenter', 14)} ME</button>
      <button class="ir-v8-bell-btn" data-mz="goal" type="button">${svgIcon('main_star', 14)} GOAL</button>`;
    containerEl.appendChild(bar); zoomHudEl = bar.querySelector('#ir-v16-map-zoom');
    hoverHudEl = document.createElement('div');
    hoverHudEl.style.cssText = 'position:absolute;bottom:10px;right:12px;padding:3px 9px;background:rgba(10,16,21,0.9);border:1px solid rgba(143,167,181,0.34);font-family:Orbitron,sans-serif;font-size:12px;color:#E6F0F5;font-variant-numeric:tabular-nums;pointer-events:none;';
    hoverHudEl.textContent = 'SCROLL ZOOM · DRAG PAN · CLICK PIN'; containerEl.appendChild(hoverHudEl);

    bar.addEventListener('click', (ev) => {
      const act = ev.target?.closest?.('[data-mz]')?.dataset?.mz; if (!act) return;
      if (act === 'in') { zoom = Math.min(6, zoom * 1.35); clampPan(); updateToolbar(); }
      else if (act === 'out') { zoom = Math.max(1, zoom / 1.35); clampPan(); updateToolbar(); }
      else if (act === 'fit') { zoom = 1; panX = 0.5; panZ = 0.5; updateToolbar(); }
      else if (act === 'me' && lastState?.player?.pos) focusWorld(lastState.player.pos[0], lastState.player.pos[2], 2.8);
      else if (act === 'goal' && lastState?.activeWaypoint?.worldPos) focusWorld(lastState.activeWaypoint.worldPos[0], lastState.activeWaypoint.worldPos[2], 2.8);
    });
    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault(); const r = canvas.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / Math.max(1, r.width)) * logicalW, py = ((ev.clientY - r.top) / Math.max(1, r.height)) * logicalH;
      const [wx, wz] = pxToWorld(px, py);
      zoom = Math.max(1, Math.min(6, zoom * (ev.deltaY < 0 ? 1.22 : 0.82)));
      panX = (wx - BOUNDS.minX) / SPAN_X - (px / logicalW - 0.5) / zoom; panZ = (wz - BOUNDS.minZ) / SPAN_Z - (py / logicalH - 0.5) / zoom;
      clampPan(); updateToolbar();
    }, { passive: false });
    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      dragging = true; dragMoved = false; dragSX = ev.clientX; dragSY = ev.clientY; startPX = panX; startPZ = panZ; canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', (ev) => {
      const r = canvas.getBoundingClientRect(), px = ((ev.clientX - r.left) / Math.max(1, r.width)) * logicalW, py = ((ev.clientY - r.top) / Math.max(1, r.height)) * logicalH;
      const [wx, wz] = pxToWorld(px, py), d = Math.round(Math.max(0, -sampleSeabedHeight(wx, wz, Number(lastState?.v8Campaign?.seed ?? seed) || 1337)));
      if (hoverHudEl) hoverHudEl.textContent = `X ${Math.round(wx)} · Z ${Math.round(wz)} · -${d}M`;
      if (!dragging) return;
      if (Math.hypot(ev.clientX - dragSX, ev.clientY - dragSY) > 5) dragMoved = true;
      if (dragMoved && zoom > 1.01) { panX = startPX - (ev.clientX - dragSX) / (Math.max(1, r.width) * zoom); panZ = startPZ - (ev.clientY - dragSY) / (Math.max(1, r.height) * zoom); clampPan(); }
    });
    canvas.addEventListener('pointerup', (ev) => {
      if (!dragging) return; dragging = false; canvas.style.cursor = 'grab'; if (dragMoved) return;
      const r = canvas.getBoundingClientRect(), px = ((ev.clientX - r.left) / Math.max(1, r.width)) * logicalW, py = ((ev.clientY - r.top) / Math.max(1, r.height)) * logicalH;
      const unlockedBells = new Set([...(lastState?.v8Campaign?.unlockedDiveBellIds || ['dry_dock_hub']), ...(lastState?.v13Campaign?.unlockedExtraBells || [])]);
      for (const bell of Object.values(V13_ALL_DIVE_BELLS)) {
        const bp = worldToPx(bell.pos[0], bell.pos[2]);
        if (Math.hypot(bp.x - px, bp.y - py) <= 18 && unlockedBells.has(bell.id)) { onSelectFastTravel(bell.id); return; }
      }
      const [wx, wz] = pxToWorld(px, py);
      const activeSeed = Number(lastState?.v8Campaign?.seed ?? seed) || 1337;
      onSetCustomWaypoint([Math.round(wx), Math.round(sampleSeabedHeight(wx, wz, activeSeed) + 4.0), Math.round(wz)]);
    });
    canvas.addEventListener('pointerleave', () => { dragging = false; if (canvas) canvas.style.cursor = 'grab'; });
    canvas.addEventListener('contextmenu', (ev) => { ev.preventDefault(); onSetCustomWaypoint(null); });
    updateToolbar(); render(); startLoop();
  }

  return { mount, render, setSnapshot(s) { lastState = s; render(s); }, unmount: stopLoop, destroy() { stopLoop(); hostEl = null; canvas = null; ctx = null; } };
}
