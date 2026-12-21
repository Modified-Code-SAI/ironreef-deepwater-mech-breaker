// Ironreef v7.0: Desktop-Only Quality Presets, Dual-Tone Livery Swatch Renderer
// & Desktop HUD Budget Constants (<= 350 LOC, zero mobile/touch/Deck references).

export const DESKTOP_QUALITY_TIERS = Object.freeze(['balanced', 'high', 'ultra']);

export const DESKTOP_QUALITY_META = Object.freeze({
  balanced: Object.freeze({ id: 'balanced', label: 'BALANCED', shadowRes: 1024, maxTris: 360000 }),
  high: Object.freeze({ id: 'high', label: 'HIGH', shadowRes: 2048, maxTris: 520000 }),
  ultra: Object.freeze({ id: 'ultra', label: 'ULTRA', shadowRes: 4096, maxTris: 700000 }),
});

export const DESKTOP_HUD_BUDGET = Object.freeze({
  maxCoverageRatio: 0.14,
  maxWords: 28,
  emojisAllowed: 0,
  minViewportWidth: 1280,
  minViewportHeight: 720,
  ultraWideClampAspect: '16 / 9',
});

export function normalizeDesktopQuality(value, fallback = 'high') {
  const key = String(value || '').trim().toLowerCase();
  if (DESKTOP_QUALITY_TIERS.includes(key)) return key;
  return DESKTOP_QUALITY_TIERS.includes(fallback) ? fallback : 'high';
}

export function formatDesktopQualityLabel(qualityId) {
  const norm = normalizeDesktopQuality(qualityId);
  return `QUALITY: ${DESKTOP_QUALITY_META[norm].label}`;
}

export function buildLiverySwatchCardsHtml(liveries = {}, unlockedLiveries = [], selectedLiveryId = 'pelagic_standard') {
  return Object.values(liveries)
    .map((lv) => {
      const unlocked = unlockedLiveries.includes(lv.id) || (lv.cost || 0) <= 0;
      const active = selectedLiveryId === lv.id;
      const shortLbl = String(lv.label || lv.id).split(/\s+/)[0];
      const dotColor = lv.swatchHex || lv.rimHex || '#22D3EE';
      const accentColor = lv.accentHex || lv.rimHex || '#67E8F9';
      return `
            <button class="ir-livery-btn" data-livery="${lv.id}" data-active="${active}" title="${lv.label}">
              <span class="ir-livery-dot" style="background:linear-gradient(135deg,${dotColor} 50%,${accentColor} 50%);box-shadow:0 0 6px ${accentColor};"></span>
              <span>${unlocked ? shortLbl : `${lv.cost}`}</span>
            </button>
          `;
    })
    .join('');
}
