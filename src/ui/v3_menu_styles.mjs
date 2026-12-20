// IRONREEF v3.0: Abyssal Descent — Bathysphere Glass-Blade Command Dock Stylesheet
// Frosted obsidian chamfered glass rail (~32% left safe column desktop, <=46% bottom dock on 390x844 mobile),
// double-stroke CNC cyan (#22D3EE) & safety amber (#F59E0B) brackets, subtle hydro-sonar scanline sheen,
// Orbitron headers + Chakra Petch tabular numerals, focus-visible rings, and 0px overflow at 1280x720.

export const V3_MENU_STYLE_ID = 'ironreef-v3-menu-styles';

export const V3_MENU_CSS = `
/* Bathysphere Glass-Blade Command Dock (Left ~32% Safe Column on Desktop) */
.ir-blade-overlay {
  padding: 14px 0 14px clamp(18px, 3.6vw, 48px);
  background: linear-gradient(90deg, rgba(4, 10, 20, 0.78) 0%, rgba(4, 10, 20, 0.40) 34%, rgba(4, 10, 20, 0.0) 64%);
}
.ir-blade-col { width: min(392px, 32vw); min-width: 318px; max-height: calc(100vh - 24px); }
.ir-glass-dock-frame {
  position: relative; width: min(396px, 32vw); min-width: 320px; max-width: 92vw;
  filter: drop-shadow(0 16px 36px rgba(2, 8, 18, 0.72)) drop-shadow(0 0 18px rgba(34, 211, 238, 0.20));
}
.ir-glass-dock {
  position: relative; display: flex; flex-direction: column; gap: 10px; padding: 18px 18px 14px;
  background-color: rgba(4, 12, 24, 0.92);
  background-image:
    repeating-linear-gradient(0deg, rgba(34, 211, 238, 0.032) 0px, rgba(34, 211, 238, 0.032) 1px, transparent 1px, transparent 4px),
    linear-gradient(164deg, rgba(6, 18, 34, 0.93) 0%, rgba(4, 12, 24, 0.91) 58%, rgba(3, 9, 18, 0.95) 100%);
  backdrop-filter: blur(14px) saturate(1.16); -webkit-backdrop-filter: blur(14px) saturate(1.16);
  border: 1px solid rgba(34, 211, 238, 0.48);
  box-shadow: inset 0 0 0 1px rgba(103, 232, 249, 0.14), inset 0 1px 18px rgba(34, 211, 238, 0.10);
  clip-path: polygon(18px 0%, calc(100% - 18px) 0%, 100% 18px, 100% calc(100% - 18px), calc(100% - 18px) 100%, 18px 100%, 0% calc(100% - 18px), 0% 18px);
  overflow: hidden;
}
.ir-glass-dock::after {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(180deg, transparent 0%, rgba(34, 211, 238, 0.07) 48%, rgba(165, 243, 252, 0.11) 50%, transparent 56%);
  background-size: 100% 220%; animation: irHydroScanline 7.5s linear infinite;
}
@keyframes irHydroScanline { 0% { background-position: 0% -110%; } 100% { background-position: 0% 210%; } }
.ir-dock-brackets { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); pointer-events: none; z-index: 3; }
.ir-dock-amber-rail {
  position: absolute; top: -1px; left: 24%; width: 34%; height: 2.5px; pointer-events: none; z-index: 4;
  background: linear-gradient(90deg, transparent 0%, #F59E0B 18%, #FDE68A 50%, #F59E0B 82%, transparent 100%);
  box-shadow: 0 0 12px rgba(245, 158, 11, 0.85);
}

/* Glass-Blade Drawers: Mech Bay (16-Entry Codex), Online Room, Options — Strict 0px Overflow at 1280x720 */
.ir-blade-col.ir-drawer-glass {
  padding: 12px 14px 11px;
  background-color: rgba(5, 14, 26, 0.92);
  background-image:
    repeating-linear-gradient(0deg, rgba(34, 211, 238, 0.025) 0px, rgba(34, 211, 238, 0.025) 1px, transparent 1px, transparent 4px),
    linear-gradient(164deg, rgba(6, 18, 34, 0.93) 0%, rgba(4, 12, 24, 0.91) 100%);
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(34, 211, 238, 0.44);
  box-shadow: inset 0 0 0 1px rgba(103, 232, 249, 0.12), 0 14px 34px rgba(2, 8, 18, 0.68);
  clip-path: polygon(14px 0%, calc(100% - 14px) 0%, 100% 14px, 100% calc(100% - 14px), calc(100% - 14px) 100%, 14px 100%, 0% calc(100% - 14px), 0% 14px);
}
.ir-blade-col.ir-bay-shell { max-height: calc(100vh - 28px); gap: 5px; }
.ir-bay-scroll { max-height: 492px; }
.ir-codex-panel { max-height: 486px; gap: 4px; padding: 6px 8px; }
.ir-codex-entry { padding: 5px 7px; }
.ir-codex-text { font-size: 10.5px; line-height: 1.24; }
.ir-opt-scroll { max-height: 368px; }

/* Header, Logotype, Pilot Rank & Salvage Bank Badge */
.ir-dock-header { display: flex; flex-direction: column; gap: 3px; text-align: center; padding-bottom: 2px; }
.ir-dock-logo {
  font-family: 'Orbitron', sans-serif; font-size: clamp(32px, 3.6vw, 44px); font-weight: 900;
  line-height: 0.94; letter-spacing: 0.08em; color: #F8FAFC;
  text-shadow: 0 0 24px rgba(34, 211, 238, 0.36), 0 3px 12px rgba(2, 8, 18, 0.88);
}
.ir-dock-subhead { font-family: 'Orbitron', sans-serif; font-size: 10.5px; font-weight: 700; letter-spacing: 0.24em; color: #38BDF8; text-transform: uppercase; }
.ir-dock-pilot-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 3px; padding: 4px 10px;
  background: rgba(4, 11, 22, 0.90); border: 1px solid rgba(34, 211, 238, 0.28);
  border-left: 2px solid #22D3EE; border-right: 2px solid #F59E0B;
  font-family: 'Orbitron', sans-serif; font-size: 9.5px; font-weight: 700; letter-spacing: 0.09em;
}
.ir-dock-rank-lbl { color: #A5F3FC; }
.ir-dock-bank-lbl { color: #FBBF24; font-family: 'Chakra Petch', sans-serif; font-size: 11px; font-weight: 700; }

/* Primary Hero CTA (-4deg Chamfered Double-Stroke Blade) */
.ir-dock-cta {
  pointer-events: auto; cursor: pointer; position: relative; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 13px 18px; color: #FFFFFF; font-family: 'Orbitron', sans-serif; font-size: 16px; font-weight: 900;
  letter-spacing: 0.14em; text-transform: uppercase; transform: skewX(-4deg);
  background-color: rgba(10, 38, 60, 0.92);
  background-image: linear-gradient(90deg, rgba(245, 158, 11, 0.28) 0%, rgba(10, 42, 66, 0.92) 22%, rgba(10, 42, 66, 0.92) 78%, rgba(245, 158, 11, 0.28) 100%);
  border: 1.5px solid rgba(34, 211, 238, 0.88); border-left: 4px solid #F59E0B; border-right: 4px solid #F59E0B;
  clip-path: polygon(10px 0%, calc(100% - 10px) 0%, 100% 10px, 100% calc(100% - 10px), calc(100% - 10px) 100%, 10px 100%, 0% calc(100% - 10px), 0% 10px);
  box-shadow: 0 0 20px rgba(34, 211, 238, 0.24), inset 0 0 14px rgba(34, 211, 238, 0.15);
  transition: transform 0.12s ease, box-shadow 0.14s ease, border-color 0.12s ease, background 0.14s ease;
}
.ir-dock-cta > * { transform: skewX(4deg); }
.ir-dock-cta:hover, .ir-dock-cta:focus-visible {
  border-color: #67E8F9; transform: skewX(-4deg) translateX(3px);
  background-color: rgba(16, 62, 92, 0.95);
  background-image: linear-gradient(90deg, rgba(245, 158, 11, 0.42) 0%, rgba(18, 68, 98, 0.95) 24%, rgba(18, 68, 98, 0.95) 76%, rgba(245, 158, 11, 0.42) 100%);
  box-shadow: 0 0 28px rgba(34, 211, 238, 0.42), 0 0 14px rgba(245, 158, 11, 0.32);
}
.ir-dock-cta:active { transform: skewX(-4deg) scale(0.985); }
.ir-cta-chev { color: #F59E0B; display: inline-flex; align-items: center; }

/* Inline Operation Briefing Card (Prev/Next Cycling Across All 6 Operations) */
.ir-op-briefing {
  display: grid; grid-template-columns: 30px 1fr 30px; align-items: stretch; gap: 5px; padding: 5px;
  background: rgba(4, 12, 24, 0.92); border: 1px solid rgba(34, 211, 238, 0.34); border-left: 3px solid #22D3EE;
  clip-path: polygon(0% 0%, calc(100% - 10px) 0%, 100% 10px, 100% 100%, 10px 100%, 0% calc(100% - 10px));
}
.ir-op-arrow {
  pointer-events: auto; cursor: pointer; display: flex; align-items: center; justify-content: center;
  background: rgba(15, 32, 52, 0.76); border: 1px solid rgba(34, 211, 238, 0.32); color: #67E8F9;
  font-family: 'Orbitron', sans-serif; font-size: 12px; font-weight: 900; transition: background 0.12s ease, border-color 0.12s ease;
}
.ir-op-arrow:hover, .ir-op-arrow:focus-visible { background: rgba(34, 211, 238, 0.24); border-color: #F59E0B; color: #FFFFFF; }
.ir-op-brief-body {
  pointer-events: auto; cursor: pointer; display: flex; flex-direction: column; gap: 3px;
  padding: 2px 5px; background: transparent; border: 0; color: #E2F1F8; text-align: left;
}
.ir-op-brief-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.ir-op-brief-title {
  font-family: 'Orbitron', sans-serif; font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em;
  color: #F8FAFC; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ir-op-grade-chip {
  flex-shrink: 0; min-width: 20px; padding: 1px 5px; text-align: center;
  font-family: 'Orbitron', sans-serif; font-size: 9.5px; font-weight: 900;
  border: 1px solid rgba(148, 163, 184, 0.35); color: #94A3B8; background: rgba(4, 10, 20, 0.85);
}
.ir-op-grade-chip[data-grade="S"] { color: #FEF08A; border-color: #FBBF24; }
.ir-op-grade-chip[data-grade="A"] { color: #67E8F9; border-color: #22D3EE; }
.ir-op-grade-chip[data-grade="B"] { color: #E2E8F0; border-color: #94A3B8; }
.ir-op-grade-chip[data-grade="C"] { color: #FCA5A5; border-color: #EF4444; }
.ir-op-brief-meta {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  font-family: 'Chakra Petch', sans-serif; font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em; color: #94A3B8;
}
.ir-op-shelf-badge {
  padding: 1px 6px; font-family: 'Orbitron', sans-serif; font-size: 8.5px; font-weight: 700; letter-spacing: 0.09em;
  background: rgba(34, 211, 238, 0.14); border: 1px solid rgba(34, 211, 238, 0.40); color: #67E8F9;
}
.ir-op-shelf-badge[data-tier="2"] { background: rgba(245, 158, 11, 0.15); border-color: rgba(245, 158, 11, 0.50); color: #FBBF24; }
.ir-op-shelf-badge[data-tier="3"] { background: rgba(244, 63, 94, 0.18); border-color: rgba(244, 63, 94, 0.54); color: #FDA4AF; }
.ir-op-target-chip { display: inline-flex; align-items: center; gap: 4px; color: #CBD5E1; }

/* v4.0 Pre-Dive Squad Wingmen & Mission Guidance Pills */
.ir-v4-predive-row {
  display: grid; grid-template-columns: 1fr auto; align-items: stretch; gap: 6px;
}
.ir-v4-squad-pills {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;
}
.ir-v4-pill {
  pointer-events: auto; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
  padding: 5px 5px; background: rgba(6, 16, 30, 0.91); border: 1px solid rgba(148, 163, 184, 0.34);
  color: #CBD5E1; font-family: 'Orbitron', sans-serif; font-size: 8.5px; font-weight: 700; letter-spacing: 0.06em;
  clip-path: polygon(0% 0%, calc(100% - 5px) 0%, 100% 5px, 100% 100%, 5px 100%, 0% calc(100% - 5px));
  transition: border-color 0.12s ease, background 0.12s ease, color 0.12s ease; white-space: nowrap;
}
.ir-v4-pill:hover, .ir-v4-pill:focus-visible { border-color: #67E8F9; color: #F8FAFC; }
.ir-v4-pill[data-active="true"] {
  border-color: #22D3EE; background: rgba(10, 44, 64, 0.93); color: #F8FAFC;
  box-shadow: inset 0 0 8px rgba(34, 211, 238, 0.18);
}
.ir-v4-guide-pill { padding: 5px 8px; border-left: 2px solid rgba(245, 158, 11, 0.45); }
.ir-v4-guide-pill[data-active="true"] {
  border-color: #F59E0B; background: rgba(48, 34, 10, 0.92); color: #FDE68A;
}

/* Navigation Rail & Secondary Compact Row */
.ir-dock-nav { display: flex; flex-direction: column; gap: 7px; }
.ir-dock-nav-sec { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.ir-dock-nav .ir-btn {
  padding: 10px 15px; font-size: 13px; background: rgba(6, 16, 30, 0.91);
  border-color: rgba(148, 163, 184, 0.34); border-left: 3px solid rgba(34, 211, 238, 0.62);
}
.ir-dock-nav-sec .ir-btn { padding: 8px 10px; font-size: 10.5px; letter-spacing: 0.08em; gap: 8px; }
.ir-dock-nav .ir-btn:hover, .ir-dock-nav .ir-btn:focus-visible { border-color: #22D3EE; box-shadow: 0 0 14px rgba(34, 211, 238, 0.25); }
[dir="rtl"] .ir-dock-cta { font-size: 14px; letter-spacing: 0.08em; padding: 12px 14px; gap: 10px; }
[dir="rtl"] .ir-dock-nav-sec .ir-btn { font-size: 9px; letter-spacing: 0.03em; padding: 8px 8px; gap: 8px; }

/* Integrated Bottom Quick-Room Strip (06_ui_hud_and_menu_design.png) */
.ir-quick-room {
  display: grid; grid-template-columns: 76px 1fr auto; align-items: center; gap: 6px;
  padding-top: 9px; border-top: 1px solid rgba(34, 211, 238, 0.32);
}
.ir-qr-code {
  pointer-events: auto; width: 100%; box-sizing: border-box; padding: 6px 4px; outline: none;
  background: rgba(4, 11, 22, 0.94); border: 1px solid rgba(34, 211, 238, 0.48); color: #F8FAFC;
  font-family: 'Orbitron', sans-serif; font-size: 13px; font-weight: 900; letter-spacing: 0.16em;
  text-align: center; text-transform: uppercase;
  clip-path: polygon(0% 0%, calc(100% - 7px) 0%, 100% 7px, 100% 100%, 7px 100%, 0% calc(100% - 7px));
}
.ir-qr-code:focus { border-color: #F59E0B; box-shadow: 0 0 10px rgba(245, 158, 11, 0.35); }
.ir-qr-pills { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.ir-qr-pill {
  pointer-events: auto; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  padding: 6px 5px; background: rgba(7, 18, 32, 0.91); border: 1px solid rgba(148, 163, 184, 0.36);
  color: #CBD5E1; font-family: 'Orbitron', sans-serif; font-size: 9px; font-weight: 700; letter-spacing: 0.08em;
}
.ir-qr-dot { width: 5px; height: 5px; border-radius: 50%; background: #64748B; }
.ir-qr-pill[data-active="true"] { border-color: #22D3EE; background: rgba(10, 44, 64, 0.93); color: #F8FAFC; }
.ir-qr-pill[data-active="true"] .ir-qr-dot { background: #22D3EE; box-shadow: 0 0 6px #22D3EE; }
.ir-qr-action {
  pointer-events: auto; cursor: pointer; padding: 6px 9px;
  background: rgba(48, 34, 10, 0.92); border: 1px solid rgba(245, 158, 11, 0.78); color: #FDE68A;
  font-family: 'Orbitron', sans-serif; font-size: 9px; font-weight: 900; letter-spacing: 0.08em;
  clip-path: polygon(0% 0%, calc(100% - 6px) 0%, 100% 6px, 100% 100%, 6px 100%, 0% calc(100% - 6px));
}
.ir-qr-action:hover, .ir-qr-action:focus-visible { background: rgba(245, 158, 11, 0.34); border-color: #FBBF24; color: #FFFFFF; }
.ir-ui-root button:focus-visible, .ir-ui-root input:focus-visible, .ir-ui-root .ir-mech-card:focus-visible {
  outline: 2px solid #F59E0B; outline-offset: 2px;
}

/* Responsive 390x844 Mobile Portrait: Bottom <=46% Safe Area Title Dock (0% Mech Overlap) */
@media (max-width: 640px) {
  #ir-blade-title.ir-blade-overlay {
    padding: 0 12px 20px 12px; align-items: flex-end; justify-content: center; overflow: hidden;
    background: linear-gradient(0deg, rgba(4, 10, 20, 0.78) 0%, rgba(4, 10, 20, 0.34) 44%, rgba(4, 10, 20, 0.0) 54%);
  }
  #ir-blade-title .ir-glass-dock-frame { width: 100%; min-width: 0; max-width: 366px; max-height: min(378px, 45vh); }
  #ir-blade-title .ir-glass-dock { padding: 10px 12px 9px; gap: 6px; }
  #ir-blade-title .ir-dock-logo { font-size: 24px; line-height: 0.96; }
  #ir-blade-title .ir-dock-subhead { font-size: 8.5px; letter-spacing: 0.18em; }
  #ir-blade-title .ir-dock-pilot-bar { margin-top: 1px; padding: 3px 8px; font-size: 8.5px; }
  #ir-blade-title .ir-dock-cta { padding: 9px 14px; font-size: 13.5px; }
  #ir-blade-title .ir-op-briefing { padding: 4px; grid-template-columns: 26px 1fr 26px; }
  #ir-blade-title .ir-op-brief-title, #ir-blade-title .ir-op-brief-meta { font-size: 9.5px; }
  #ir-blade-title .ir-v4-predive-row { gap: 4px; }
  #ir-blade-title .ir-v4-squad-pills { gap: 3px; }
  #ir-blade-title .ir-v4-pill { padding: 4px 3px; font-size: 7.5px; letter-spacing: 0.04em; }
  #ir-blade-title .ir-v4-guide-pill { padding: 4px 6px; }
  #ir-blade-title .ir-dock-nav { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
  #ir-blade-title .ir-dock-nav-sec { display: contents; }
  #ir-blade-title .ir-dock-nav .ir-btn { padding: 7px 9px; font-size: 9.5px; letter-spacing: 0.06em; }
  #ir-blade-title .ir-quick-room { padding-top: 6px; grid-template-columns: 64px 1fr auto; gap: 4px; }
  #ir-blade-title .ir-qr-code { padding: 5px 2px; font-size: 11.5px; letter-spacing: 0.12em; }
  #ir-blade-title .ir-qr-pill { padding: 5px 4px; font-size: 8.5px; }
  #ir-blade-title .ir-qr-action { padding: 5px 7px; font-size: 8.5px; }
}
`;

export function injectV3MenuStyles(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || !doc.head) return null;
  let style = doc.getElementById(V3_MENU_STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = V3_MENU_STYLE_ID;
    doc.head.appendChild(style);
  }
  style.textContent = V3_MENU_CSS;
  return style;
}
