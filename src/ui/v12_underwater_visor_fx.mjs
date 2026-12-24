// Ironreef v12.0: Ultra-Subtle Peripheral Bathysphere Hydro-Visor & Biome Arrival Watermarks.
// Center 88% stays 100% clear; respects reducedMotion & highVisibility accessibility toggles.

import { invalidateHudExclusionCache } from './v9_hud_and_map_polish.mjs';

export const V12_VISOR_STYLE_ID = 'ironreef-v12-visor-styles';

const BIOME_DISPLAY = Object.freeze({
  coral_shelf: Object.freeze({ title: 'SUNLIT CORAL SHELF', sub: '0M – -60M · SHALLOW REEF' }),
  kelp_forest: Object.freeze({ title: 'GIANT KELP FOREST', sub: '-60M – -150M · TWILIGHT CANOPY' }),
  sunken_wreck: Object.freeze({ title: 'TWILIGHT DREADNOUGHTS', sub: '-150M – -350M · CARRIER IX GRAVEYARD' }),
  basalt_canyon: Object.freeze({ title: 'MIDNIGHT ABYSSAL CHASM', sub: '-350M – -750M · MK II SUIT RECOMMENDED' }),
  abyssal_trench: Object.freeze({ title: 'ABYSSAL TRENCH', sub: '-750M – -1,350M · MK III SUIT RECOMMENDED' }),
  hadal_void: Object.freeze({ title: 'HADOPELAGIC VOID', sub: '-1,350M – -1,850M · MK V SOVEREIGN DEPTH' }),
});

const VISOR_CSS = `
.ir-v12-visor { position:fixed; inset:0; pointer-events:none; z-index:18; display:none; overflow:hidden; }
.ir-v12-visor[data-visible="true"] { display:block; }
.ir-v12-visor-rim { position:absolute; inset:0; box-shadow:inset 0 0 84px rgba(14,116,144,0.28), inset 0 22px 60px rgba(125,211,252,0.12); transition:box-shadow 900ms ease; }
.ir-v12-visor-rim[data-deep="true"] { box-shadow:inset 0 0 110px rgba(4,12,32,0.58), inset 0 0 36px rgba(56,189,248,0.16); }
.ir-v12-visor-flash { position:absolute; inset:0; opacity:0; background:radial-gradient(ellipse at 50% 50%, transparent 56%, rgba(186,230,253,0.26) 100%); transition:opacity 240ms ease; }
.ir-v12-biome-card { position:fixed; top:184px; left:50%; transform:translateX(-50%); text-align:center; pointer-events:none; z-index:44; opacity:0; transition:opacity 520ms ease; }
.ir-v12-biome-card[data-open="true"] { opacity:1; }
body[data-v15-boss-open="true"] .ir-v12-biome-card { opacity:0 !important; display:none !important; }
.ir-v12-biome-title { font-family:'Orbitron',sans-serif; font-size:clamp(18px,2vw,26px); font-weight:800; letter-spacing:0.20em; color:#F8FAFC; text-shadow:0 2px 16px rgba(2,12,26,0.92),0 0 24px rgba(34,211,238,0.45); }
.ir-v12-biome-sub { font-family:'Chakra Petch',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.18em; color:#BAE6FD; margin-top:3px; text-shadow:0 1px 8px rgba(2,8,18,0.95); }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V12_VISOR_STYLE_ID);
  if (!s) { s = document.createElement('style'); s.id = V12_VISOR_STYLE_ID; document.head.appendChild(s); }
  s.textContent = VISOR_CSS;
}

export function createV12UnderwaterVisorFx({ mountEl = null } = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return { setVisible: () => {}, triggerWaterSplash: () => {}, update: () => {}, destroy: () => {} };
  }
  injectStyle();
  const root = document.createElement('div');
  root.className = 'ir-v12-visor';
  root.dataset.visible = 'false';
  root.innerHTML = `
    <div class="ir-v12-visor-rim" id="ir-v12-visor-rim" data-deep="false"></div>
    <div class="ir-v12-visor-flash" id="ir-v12-visor-flash"></div>
    <div class="ir-v12-biome-card" id="ir-v12-biome-card" data-open="false" aria-live="polite">
      <div class="ir-v12-biome-title" id="ir-v12-biome-title"></div>
      <div class="ir-v12-biome-sub" id="ir-v12-biome-sub"></div>
    </div>
  `;
  mountEl.appendChild(root);
  const rimEl = root.querySelector('#ir-v12-visor-rim');
  const flashEl = root.querySelector('#ir-v12-visor-flash');
  const cardEl = root.querySelector('#ir-v12-biome-card');
  const titleEl = root.querySelector('#ir-v12-biome-title');
  const subEl = root.querySelector('#ir-v12-biome-sub');

  let lastBiomeId = null;
  let lastDeepStr = '';
  let lastRimOpacity = '';
  let biomeCardRem = 0;
  let flashRem = 0;

  return {
    setVisible(vis) {
      const show = Boolean(vis);
      root.dataset.visible = String(show);
      if (!show) {
        biomeCardRem = 0;
        if (cardEl) cardEl.dataset.open = 'false';
        if (typeof document !== 'undefined' && document.body?.dataset) {
          document.body.dataset.v12BiomeOpen = 'false';
        }
        invalidateHudExclusionCache();
      }
    },
    triggerWaterSplash(intensity = 0.7) {
      flashRem = 0.28;
      if (flashEl) flashEl.style.opacity = String(Math.min(0.85, Math.max(0.2, intensity)));
    },
    update({ biomeId = 'coral_shelf', depthM = 0, dt = 0.016, highVisibility = false } = {}) {
      if (rimEl) {
        const deepStr = String(depthM > 320);
        if (deepStr !== lastDeepStr) { lastDeepStr = deepStr; rimEl.dataset.deep = deepStr; }
        const rimOp = highVisibility ? '0.28' : '1';
        if (rimOp !== lastRimOpacity) { lastRimOpacity = rimOp; rimEl.style.opacity = rimOp; }
      }
      if (flashRem > 0) {
        flashRem = Math.max(0, flashRem - dt);
        if (flashRem <= 0 && flashEl) flashEl.style.opacity = '0';
      }
      const dM = Math.max(0, Number(depthM) || 0);
      const depthBiomeId = dM < 60 ? 'coral_shelf' : dM < 150 ? 'kelp_forest' : dM < 350 ? 'sunken_wreck' : dM < 750 ? 'basalt_canyon' : dM < 1350 ? 'abyssal_trench' : 'hadal_void';
      const activeBiome = depthBiomeId || biomeId;
      if (activeBiome && activeBiome !== lastBiomeId) {
        const firstCheck = lastBiomeId === null;
        lastBiomeId = activeBiome;
        const info = BIOME_DISPLAY[activeBiome];
        if (info && !firstCheck) {
          if (titleEl) titleEl.textContent = info.title;
          if (subEl) subEl.textContent = info.sub;
          if (cardEl) cardEl.dataset.open = 'true';
          if (document.body?.dataset) document.body.dataset.v12BiomeOpen = 'true';
          invalidateHudExclusionCache();
          biomeCardRem = 3.2;
        }
      }
      if (biomeCardRem > 0) {
        biomeCardRem = Math.max(0, biomeCardRem - dt);
        if (biomeCardRem <= 0 && cardEl) {
          cardEl.dataset.open = 'false';
          if (document.body?.dataset) document.body.dataset.v12BiomeOpen = 'false';
          invalidateHudExclusionCache();
        }
      }
    },
    destroy() { root.remove(); },
  };
}
