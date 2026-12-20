// Ironreef v5.0: 32:9 Safe-Zone Clamp, #0D0A12 Polish, 150ms Ghost Bar,
// 210ms/140ms Interruptible Modal Transitions, 1280x800 Deck >=12px Floor,
// RTL Mirroring, and Deterministic Screen-Space Marker Anti-Overlap Solver.

export const V5_HUD_POLISH_STYLE_ID = 'ironreef-v5-hud-polish-styles';

export const V5_HUD_POLISH_CSS = `
/* 32:9 Ultra-Wide 16:9 Safe-Zone Clamp (corner quadrants anchor inside #hud-safezone) */
#hud-safezone .ir-hud {
  position: relative;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
#hud-safezone .ir-vitals-cluster,
#hud-safezone .ir-skills,
#hud-safezone .ir-depth-rail,
#hud-safezone .ir-hydrophone,
#hud-safezone .ir-boss-bar,
#hud-safezone .ir-fps-pill,
#hud-safezone .ir-ctx-prompt,
#hud-safezone .ir-divebell-prompt {
  position: absolute;
}

/* #0D0A12 Obsidian-Indigo Chassis & Tabular Numerals */
.ir-ui-root,
.ir-hud {
  font-variant-numeric: tabular-nums;
}
.ir-hud .ir-skill-slot,
.ir-hud .ir-depth-val,
.ir-hud .ir-shelf-pill,
.ir-hud .ir-relic-pill,
.ir-hud .ir-ctx-prompt,
.ir-hud .ir-divebell-prompt,
.ir-hud .ir-boss-head,
.ir-hud .ir-hull-shell,
.ir-hud .ir-cap-shell {
  background-color: rgba(13, 10, 18, 0.88);
  box-shadow: inset 0 0 0 1px rgba(103, 232, 249, 0.14), 0 4px 14px rgba(13, 10, 18, 0.55);
}
.ir-glass-dock,
.ir-blade-col.ir-drawer-glass {
  background-color: rgba(13, 10, 18, 0.92);
}

/* 150ms Delayed Ghost-Damage Bar */
.ir-hull-trail {
  transition: width 380ms cubic-bezier(0.22, 1, 0.36, 1) 150ms;
}

/* Interruptible 210ms Enter / 140ms Exit Modal Transitions */
.ir-blade-overlay {
  transition: opacity 210ms cubic-bezier(0.16, 1, 0.3, 1), transform 210ms cubic-bezier(0.16, 1, 0.3, 1);
  opacity: 1;
  transform: translateY(0);
}
.ir-blade-overlay[data-modal-state="closing"] {
  transition: opacity 140ms ease-in, transform 140ms ease-in;
  opacity: 0;
  transform: translateY(8px);
  pointer-events: none;
}
.ir-blade-overlay[data-modal-state="open"] {
  opacity: 1;
  transform: translateY(0);
}

/* Interactive Keybind Rebind Rows */
.ir-rebind-btn {
  pointer-events: auto;
  cursor: pointer;
  padding: 3px 8px;
  min-width: 72px;
  text-align: center;
  background: rgba(13, 10, 18, 0.92);
  border: 1px solid rgba(34, 211, 238, 0.44);
  color: #FDE68A;
  font-family: 'Orbitron', sans-serif;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
}
.ir-rebind-btn[data-listening="true"] {
  border-color: #F59E0B;
  background: rgba(245, 158, 11, 0.24);
  color: #FFFFFF;
}

/* Steam Deck 1280x800 & Desktop Readability Floor (>= 12px) */
@media (min-width: 1024px) {
  .ir-hud .ir-skill-key,
  .ir-hud .ir-wmarker-lbl,
  .ir-hud .ir-shelf-pill,
  .ir-hud .ir-relic-pill,
  .ir-hud .ir-depth-val,
  .ir-hud .ir-score-row,
  .ir-hud .ir-vitals-subrow,
  .ir-hud .ir-cargo-tag,
  .ir-hud .ir-net-tag,
  .ir-ctrl-row,
  .ir-btn-sm {
    font-size: 12px;
  }
  .ir-hud .ir-depth-rail {
    width: 76px;
  }
  .ir-hud .ir-skill-slot {
    width: 48px;
    height: 48px;
  }
}

/* RTL Logical Mirroring (?dir=rtl) */
[dir="rtl"] .ir-blade-overlay {
  justify-content: flex-end;
  padding: 24px clamp(18px, 4vw, 52px) 24px 0;
  background: linear-gradient(270deg, rgba(13, 10, 18, 0.90) 0%, rgba(13, 10, 18, 0.54) 34%, rgba(13, 10, 18, 0.0) 68%);
}
[dir="rtl"] .ir-vitals-cluster {
  left: auto;
  right: 18px;
}
[dir="rtl"] .ir-skills {
  right: auto;
  left: 18px;
}
[dir="rtl"] .ir-depth-rail {
  right: auto;
  left: 14px;
}
[dir="rtl"] .ir-dock-cta,
[dir="rtl"] .ir-btn {
  flex-direction: row-reverse;
}
[dir="rtl"] .ir-ctrl-row {
  flex-direction: row-reverse;
}
`;

export function injectV5HudPolishStyles(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || !doc.head) return null;
  let style = doc.getElementById(V5_HUD_POLISH_STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = V5_HUD_POLISH_STYLE_ID;
    doc.head.appendChild(style);
  }
  style.textContent = V5_HUD_POLISH_CSS;
  return style;
}

function rectsOverlap(a, b, pad = 8) {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) * 0.5 + pad &&
    Math.abs(a.y - b.y) < (a.height + b.height) * 0.5 + pad
  );
}

/**
 * Pure deterministic screen-space anti-overlap solver separating projected world markers
 * (e.g., BELL [F], VAULT [F]) from transient HUD toasts (e.g., MINE DETONATED) and siblings.
 * All rects use center coordinates { x, y, width, height }.
 */
export function resolveHudMarkerOverlaps(
  markers = [],
  obstacles = [],
  viewport = { width: 1280, height: 720, minX: 36, maxX: 1150, minY: 88, maxY: 610 }
) {
  const minX = Number.isFinite(viewport.minX) ? viewport.minX : 36;
  const maxX = Number.isFinite(viewport.maxX) ? viewport.maxX : Math.max(minX + 40, (viewport.width || 1280) - 130);
  const minY = Number.isFinite(viewport.minY) ? viewport.minY : 88;
  const maxY = Number.isFinite(viewport.maxY) ? viewport.maxY : Math.max(minY + 40, (viewport.height || 720) - 110);
  const pad = 8;

  const placed = markers.map((m, idx) => ({
    id: m.id ?? idx,
    origIndex: m.origIndex ?? idx,
    x: Math.max(minX, Math.min(maxX, Number(m.x) || 0)),
    y: Math.max(minY, Math.min(maxY, Number(m.y) || 0)),
    width: Math.max(24, Number(m.width) || 88),
    height: Math.max(24, Number(m.height) || 58),
  }));

  const normObs = obstacles
    .filter((o) => o && Number.isFinite(o.x) && Number.isFinite(o.y) && o.width > 0 && o.height > 0)
    .map((o) => ({ x: o.x, y: o.y, width: o.width, height: o.height }));

  for (let pass = 0; pass < 12; pass++) {
    let moved = false;
    // 1. Push markers clear of fixed obstacles (toasts / dive-bell banner)
    for (let i = 0; i < placed.length; i++) {
      const m = placed[i];
      for (let k = 0; k < normObs.length; k++) {
        const obs = normObs[k];
        if (!rectsOverlap(m, obs, pad)) continue;
        const needY = (m.height + obs.height) * 0.5 + pad - Math.abs(m.y - obs.y);
        const dirY = m.y <= obs.y ? -1 : 1;
        const candY = m.y + dirY * Math.max(needY, 12);
        if (candY >= minY && candY <= maxY) {
          m.y = candY;
        } else {
          const flippedY = m.y - dirY * Math.max(needY, 12);
          if (flippedY >= minY && flippedY <= maxY) {
            m.y = flippedY;
          } else {
            const needX = (m.width + obs.width) * 0.5 + pad - Math.abs(m.x - obs.x);
            m.x = Math.max(minX, Math.min(maxX, m.x + (m.x <= obs.x ? -needX : needX)));
          }
        }
        moved = true;
      }
    }
    // 2. Push colliding sibling markers apart
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i];
        const b = placed[j];
        if (!rectsOverlap(a, b, pad)) continue;
        const pushY = ((a.height + b.height) * 0.5 + pad - Math.abs(a.y - b.y)) * 0.5 + 2;
        if (a.y <= b.y) {
          a.y = Math.max(minY, a.y - pushY);
          b.y = Math.min(maxY, b.y + pushY);
        } else {
          b.y = Math.max(minY, b.y - pushY);
          a.y = Math.min(maxY, a.y + pushY);
        }
        if (rectsOverlap(a, b, pad)) {
          const shiftX = (a.width + b.width) * 0.25 + pad;
          if (a.x <= b.x) {
            a.x = Math.max(minX, a.x - shiftX);
            b.x = Math.min(maxX, b.x + shiftX);
          } else {
            b.x = Math.max(minX, b.x - shiftX);
            a.x = Math.min(maxX, a.x + shiftX);
          }
        }
        moved = true;
      }
    }
    if (!moved) break;
  }

  return placed;
}
