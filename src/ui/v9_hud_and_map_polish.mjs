// Ironreef v9.0: Pure HUD Exclusion Solver, Cardinal Degree Compass Tape,
// Hillshaded Bathymetric Map Baker & Audio-Log Waveform SVG Kit (<= 350 LOC).
// Zero DOM dependencies for pure helpers (directly unit-testable in Node).

import { sampleSeabedHeight } from '../sim/world_gen.mjs';

/**
 * Push a projected 3D-to-screen world marker outside all padded edge/corner HUD rects.
 * Returns { x, y, hidden } where hidden=true if the marker cannot clear a huge panel cleanly.
 */
export function applyHudExclusion(x, y, w, h, rects, vpW, vpH, pad = 14) {
  let mx = Math.max(pad + w * 0.5, Math.min(vpW - pad - w * 0.5, Number(x) || 0));
  let my = Math.max(pad + h * 0.5, Math.min(vpH - pad - h * 0.5, Number(y) || 0));
  let hidden = false;
  if (!Array.isArray(rects) || rects.length === 0) return { x: Math.round(mx), y: Math.round(my), hidden };

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (!r || r.right <= r.left || r.bottom <= r.top) continue;
      const l = r.left - pad;
      const ri = r.right + pad;
      const t = r.top - pad;
      const b = r.bottom + pad;
      if (mx + w * 0.5 > l && mx - w * 0.5 < ri && my + h * 0.5 > t && my - h * 0.5 < b) {
        const pL = mx + w * 0.5 - l;
        const pR = ri - (mx - w * 0.5);
        const pT = my + h * 0.5 - t;
        const pB = b - (my - h * 0.5);
        const minP = Math.min(pL, pR, pT, pB);
        if (minP === pL) mx -= pL;
        else if (minP === pR) mx += pR;
        else if (minP === pT) my -= pT;
        else my += pB;
        mx = Math.max(pad + w * 0.5, Math.min(vpW - pad - w * 0.5, mx));
        my = Math.max(pad + h * 0.5, Math.min(vpH - pad - h * 0.5, my));
      }
    }
  }

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (!r || r.right <= r.left || r.bottom <= r.top) continue;
    if (mx + w * 0.45 > r.left && mx - w * 0.45 < r.right && my + h * 0.45 > r.top && my - h * 0.45 < r.bottom) {
      hidden = true;
      break;
    }
  }
  return { x: Math.round(mx), y: Math.round(my), hidden };
}

let _exclCacheRects = [];
let _exclCacheAtMs = 0;
let _exclCacheW = 0;
let _exclCacheH = 0;
export function invalidateHudExclusionCache() { _exclCacheAtMs = 0; }

/**
 * Collect padded exclusion DOMRects for active corner/edge HUD chrome inside #hud-safezone.
 * Cached for 250ms per viewport size so 60 Hz HUD updates perform zero forced layout reflow!
 */
export function collectActiveHudExclusionRects(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return [];
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const vw = typeof window !== 'undefined' ? window.innerWidth || 0 : 0;
  const vh = typeof window !== 'undefined' ? window.innerHeight || 0 : 0;
  if (_exclCacheAtMs > 0 && nowMs - _exclCacheAtMs < 250 && vw === _exclCacheW && vh === _exclCacheH) {
    return _exclCacheRects;
  }
  const selectors = [
    '#ir-v8-obj',
    '#ir-v8-comms[data-active="true"]',
    '#ir-v8-heat-box',
    '.ir-skills',
    '.ir-vitals',
    '.ir-depth-rail',
    '.ir-compass',
    '.ir-v8-keys',
    '#ir-ctx-prompt',
    '#ir-divebell-prompt',
    '#ir-v12-biome-card[data-open="true"]',
    '#ir-v12-toast[data-open="true"]',
    '#ir-v12-coach[data-open="true"]',
    '#ir-v12-radar',
    '#ir-v12-badges',
    '#ir-v15-boss-bar[data-open="true"]',
  ];
  const out = [];
  for (let i = 0; i < selectors.length; i++) {
    const el = doc.querySelector(selectors[i]);
    if (!el || !el.getBoundingClientRect) continue;
    if (typeof window !== 'undefined') {
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.08) continue;
    }
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) {
      out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
  }
  _exclCacheRects = out;
  _exclCacheAtMs = nowMs;
  _exclCacheW = vw;
  _exclCacheH = vh;
  return out;
}

const CARDINAL_LABELS = Object.freeze({
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
});

/**
 * Render crisp scrolling Cardinal & Degree Bearing Compass SVG internals (340 x 30 viewBox).
 */
export function buildCardinalCompassSvg(headingDeg = 0, bearingBlips = []) {
  const normHdg = ((Math.round(Number(headingDeg) || 0) % 360) + 360) % 360;
  const center = 170;
  const pxPerDeg = 1.85; // ~168 deg visible arc
  let ticksSvg = '';

  for (let offset = -84; offset <= 84; offset += 15) {
    const rawDeg = normHdg + offset;
    const snap = Math.round(rawDeg / 15) * 15;
    const delta = snap - normHdg;
    const x = center + delta * pxPerDeg;
    if (x < 10 || x > 330) continue;
    const d360 = ((snap % 360) + 360) % 360;
    const card = CARDINAL_LABELS[d360];
    const edgeFade = Math.max(0.2, Math.min(1, 1 - Math.abs(x - center) / 168));
    if (card) {
      const isMain = d360 % 90 === 0;
      ticksSvg += `<text x="${x.toFixed(1)}" y="14" text-anchor="middle" fill="${isMain ? '#F8FAFC' : '#CBD5E1'}" font-family="Orbitron, sans-serif" font-size="12" font-weight="${isMain ? '800' : '700'}" opacity="${edgeFade.toFixed(2)}">${card}</text>`;
      ticksSvg += `<line x1="${x.toFixed(1)}" y1="18" x2="${x.toFixed(1)}" y2="23" stroke="${isMain ? '#22D3EE' : '#8FA7B5'}" stroke-width="1.3" opacity="${edgeFade.toFixed(2)}"/>`;
    } else {
      ticksSvg += `<line x1="${x.toFixed(1)}" y1="19" x2="${x.toFixed(1)}" y2="22.5" stroke="#475569" stroke-width="1" opacity="${(edgeFade * 0.72).toFixed(2)}"/>`;
    }
  }

  let blipsSvg = '';
  const halfPi = Math.PI * 0.5;
  const prio = { objective: -2, side_quest: -1, boss: 0, leviathan: 0, salvage: 1, bravo: 2, alpha: 3 };
  const sortedBlips = [...bearingBlips].filter((b) => b && Math.abs(b.relAngleRad) <= halfPi)
    .sort((a, b) => (prio[a.kind] ?? 4) - (prio[b.kind] ?? 4));
  const placedX = [];
  for (let i = 0; i < sortedBlips.length; i++) {
    const b = sortedBlips[i];
    const bx = center + (b.relAngleRad / halfPi) * 154;
    if (placedX.some((px) => Math.abs(px - bx) < 11.5)) continue;
    placedX.push(bx);
    const op = Math.max(0.35, Math.min(1, b.alpha ?? b.strength ?? 1)).toFixed(2);
    if (b.kind === 'objective') {
      blipsSvg += `<polygon points="${bx.toFixed(1)},16 ${(bx + 5.5).toFixed(1)},23 ${bx.toFixed(1)},30 ${(bx - 5.5).toFixed(1)},23" fill="#F59E0B" stroke="#FFFBEB" stroke-width="1.2" opacity="${op}" />`;
    } else if (b.kind === 'side_quest') {
      blipsSvg += `<polygon points="${bx.toFixed(1)},17 ${(bx + 5).toFixed(1)},23 ${bx.toFixed(1)},29 ${(bx - 5).toFixed(1)},23" fill="#2DD4BF" stroke="#ECFEFF" stroke-width="1.0" opacity="${op}" />`;
    } else if (b.kind === 'alpha') {
      blipsSvg += `<polyline points="${(bx - 4).toFixed(1)},26 ${bx.toFixed(1)},21 ${(bx + 4).toFixed(1)},26" fill="none" stroke="#22D3EE" stroke-width="1.8" opacity="${op}" />`;
    } else if (b.kind === 'bravo') {
      blipsSvg += `<polygon points="${bx.toFixed(1)},19 ${(bx + 4.5).toFixed(1)},23.5 ${bx.toFixed(1)},28 ${(bx - 4.5).toFixed(1)},23.5" fill="#F59E0B" opacity="${op}" />`;
    } else if (b.kind === 'boss' || b.kind === 'leviathan') {
      blipsSvg += `<circle cx="${bx.toFixed(1)}" cy="23.5" r="4.5" fill="none" stroke="#F43F5E" stroke-width="2" opacity="${op}" />`;
    } else if (b.kind === 'salvage') {
      blipsSvg += `<polygon points="${bx.toFixed(1)},19.5 ${(bx + 4).toFixed(1)},23.5 ${bx.toFixed(1)},27.5 ${(bx - 4).toFixed(1)},23.5" fill="#F59E0B" stroke="#FEF3C7" stroke-width="0.7" opacity="${op}" />`;
    } else {
      blipsSvg += `<polygon points="${bx.toFixed(1)},20 ${(bx + 3.5).toFixed(1)},26.5 ${(bx - 3.5).toFixed(1)},26.5" fill="#FB7185" opacity="${op}" />`;
    }
  }

  return `${ticksSvg}${blipsSvg}`;
}

/**
 * Deterministic crisp SVG audio-log waveform matching Look-Dev Plate 05.
 */
export function buildAudioWaveformSvg(seedStr = 'log', accentHex = '#22D3EE', width = 148, height = 16) {
  let h = 2166136261 >>> 0;
  const s = String(seedStr || 'log');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const bars = 26;
  const step = width / bars;
  let rects = '';
  for (let i = 0; i < bars; i++) {
    h = (Math.imul(1664525, h) + 1013904223) >>> 0;
    const amp = 0.22 + (h / 0xffffffff) * 0.78;
    const env = 0.45 + 0.55 * Math.sin((i / (bars - 1)) * Math.PI);
    const bh = Math.max(2, Math.round(height * amp * env));
    const y = Math.round((height - bh) * 0.5);
    const x = (i * step + 1).toFixed(1);
    const op = (0.45 + 0.55 * env).toFixed(2);
    rects += `<rect x="${x}" y="${y}" width="2.2" height="${bh}" rx="1" fill="${accentHex}" opacity="${op}"/>`;
  }
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true" style="display:block;flex-shrink:0;">${rects}</svg>`;
}

/**
 * Fast 520x310 directional hillshaded bathymetric sonar canvas baker (4x faster than 1040x620!).
 * Draws NW sunlight relief shading + major 30m / minor 10m contour isolines + subtle sonar grid.
 */
function shadeBathymetryRows(data, depths, yStart, yEnd, w, h, stepX, stepZ) {
  const lx = -0.62, ly = 0.52, lz = -0.59;
  for (let y = yStart; y < yEnd; y++) {
    const y0 = y > 0 ? y - 1 : 0, y1 = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const x0 = x > 0 ? x - 1 : 0, x1 = x < w - 1 ? x + 1 : w - 1, d = depths[y * w + x];
      const dhdx = -(depths[y * w + x1] - depths[y * w + x0]) / (2 * stepX), dhdz = -(depths[y1 * w + x] - depths[y0 * w + x]) / (2 * stepZ);
      const nx = -dhdx * 2.2, nz = -dhdz * 2.2, nLen = Math.hypot(nx, 1.0, nz) || 1;
      const shade = 0.62 + Math.max(0, Math.min(1, (nx * lx + ly + nz * lz) / nLen)) * 0.68, t = Math.min(1, d / 1800);
      let r = (10 + (1 - t) * 30) * shade, g = (22 + (1 - t) * 114) * shade, b = (58 + (1 - t) * 110) * shade;
      const dCont = Math.max(0, d + Math.sin(x * 0.14 + y * 0.09) * Math.cos(x * 0.07 - y * 0.13) * 2.4);
      const dGrad = Math.max(0.55, Math.hypot(dhdx, dhdz) * Math.max(stepX, stepZ));
      const wMaj = Math.max(0, 1 - Math.min(dCont % 120, 120 - (dCont % 120)) / (dGrad * 1.4));
      const wMin = Math.max(0, 1 - Math.min(dCont % 40, 40 - (dCont % 40)) / (dGrad * 1.0));
      if (wMaj > 0) { r += (d > 900 ? 28 : 30) * wMaj; g += (d > 900 ? 46 : 88) * wMaj; b += (d > 900 ? 88 : 106) * wMaj; }
      else if (wMin > 0) { r += 10 * wMin; g += 24 * wMin; b += 36 * wMin; }
      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r))); data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b))); data[idx + 3] = 255;
    }
  }
}

function finalizeBathymetryCanvas(off, octx, img, w, h) {
  octx.putImageData(img, 0, 0);
  octx.strokeStyle = 'rgba(103,232,249,0.10)'; octx.lineWidth = 1;
  for (let gx = Math.round(w / 8); gx < w; gx += Math.round(w / 8)) { octx.beginPath(); octx.moveTo(gx, 0); octx.lineTo(gx, h); octx.stroke(); }
  for (let gy = Math.round(h / 6); gy < h; gy += Math.round(h / 6)) { octx.beginPath(); octx.moveTo(0, gy); octx.lineTo(w, gy); octx.stroke(); }
  return off;
}

export function bakeHillshadedBathymetryCanvas(bounds, seed = 1337, w = 520, h = 310) {
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas'); off.width = w; off.height = h;
  const octx = off.getContext('2d'), depths = new Float32Array(w * h);
  const spanX = bounds.maxX - bounds.minX, spanZ = bounds.maxZ - bounds.minZ;
  for (let y = 0; y < h; y++) {
    const wz = bounds.minZ + (y / h) * spanZ, row = y * w;
    for (let x = 0; x < w; x++) depths[row + x] = Math.max(0, -sampleSeabedHeight(bounds.minX + (x / w) * spanX, wz, seed));
  }
  const img = octx.createImageData(w, h);
  shadeBathymetryRows(img.data, depths, 0, h, w, h, spanX / w, spanZ / h);
  return finalizeBathymetryCanvas(off, octx, img, w, h);
}

export async function bakeHillshadedBathymetryCanvasAsync(bounds, seed = 1337, w = 240, h = 144, { rowsPerSlice = 16 } = {}) {
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas'); off.width = w; off.height = h;
  const octx = off.getContext('2d'), depths = new Float32Array(w * h);
  const spanX = bounds.maxX - bounds.minX, spanZ = bounds.maxZ - bounds.minZ, slice = Math.max(4, rowsPerSlice | 0);
  const yieldRaf = () => (typeof requestAnimationFrame === 'function' ? new Promise((r) => requestAnimationFrame(() => r())) : Promise.resolve());
  for (let y0 = 0; y0 < h; y0 += slice) {
    const yEnd = Math.min(h, y0 + slice);
    for (let y = y0; y < yEnd; y++) {
      const wz = bounds.minZ + (y / h) * spanZ, row = y * w;
      for (let x = 0; x < w; x++) depths[row + x] = Math.max(0, -sampleSeabedHeight(bounds.minX + (x / w) * spanX, wz, seed));
    }
    await yieldRaf();
  }
  const img = octx.createImageData(w, h);
  for (let y0 = 0; y0 < h; y0 += slice) {
    shadeBathymetryRows(img.data, depths, y0, Math.min(h, y0 + slice), w, h, spanX / w, spanZ / h);
    await yieldRaf();
  }
  return finalizeBathymetryCanvas(off, octx, img, w, h);
}
