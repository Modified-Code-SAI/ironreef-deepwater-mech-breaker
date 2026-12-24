// Ironreef Engine: AAA Studio UI/UX Genre Themes, SVG Vector Icons & Micro-Synth.

export const GENRE_THEMES = {
  anime_kinetic: {
    displayFont: "'Russo One', 'Chakra Petch', sans-serif",
    uiFont: "'Chakra Petch', sans-serif",
    skewDeg: '-9deg',
    clipPlate: 'polygon(14px 0%, 100% 0%, calc(100% - 14px) 100%, 0% 100%)',
    primaryAccent: '#f59e0b',
    secondaryAccent: '#38bdf8',
    hpGradient: 'linear-gradient(90deg, #16a34a 0%, #4ade80 65%, #bbf7d0 100%)',
    energyGradient: 'linear-gradient(90deg, #0284c7 0%, #38bdf8 60%, #fef08a 100%)',
    surfaceBg: 'rgba(8, 12, 24, 0.82)',
  },
  dark_fantasy: {
    displayFont: "'Cinzel', serif",
    uiFont: "'Rajdhani', sans-serif",
    skewDeg: '0deg',
    clipPlate: 'polygon(10px 0%, calc(100% - 10px) 0%, 100% 50%, calc(100% - 10px) 100%, 10px 100%, 0% 50%)',
    primaryAccent: '#d97706',
    secondaryAccent: '#eab308',
    hpGradient: 'linear-gradient(90deg, #7f1d1d 0%, #dc2626 75%, #fca5a5 100%)',
    energyGradient: 'linear-gradient(90deg, #1e3a8a 0%, #3b82f6 80%, #93c5fd 100%)',
    surfaceBg: 'rgba(12, 10, 14, 0.86)',
  },
  tactical_scifi: {
    displayFont: "'Orbitron', sans-serif",
    uiFont: "'Chakra Petch', sans-serif",
    skewDeg: '0deg',
    clipPlate: 'polygon(0% 0%, calc(100% - 16px) 0%, 100% 16px, 100% 100%, 16px 100%, 0% calc(100% - 16px))',
    primaryAccent: '#06b6d4',
    secondaryAccent: '#22d3ee',
    hpGradient: 'linear-gradient(90deg, #0d9488 0%, #2dd4bf 80%, #ccfbf1 100%)',
    energyGradient: 'linear-gradient(90deg, #4f46e5 0%, #818cf8 80%, #e0e7ff 100%)',
    surfaceBg: 'rgba(6, 14, 24, 0.80)',
  },
  heroic_stylized: {
    displayFont: "'Bebas Neue', sans-serif",
    uiFont: "'Plus Jakarta Sans', sans-serif",
    skewDeg: '-4deg',
    clipPlate: 'polygon(10px 0%, 100% 0%, calc(100% - 10px) 100%, 0% 100%)',
    primaryAccent: '#fbbf24',
    secondaryAccent: '#f43f5e',
    hpGradient: 'linear-gradient(90deg, #059669 0%, #34d399 75%, #a7f3d0 100%)',
    energyGradient: 'linear-gradient(90deg, #d97706 0%, #fbbf24 75%, #fef3c7 100%)',
    surfaceBg: 'rgba(13, 18, 30, 0.82)',
  },
};

export const AAA_SVG_ICONS = {
  strike: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14.5 4.5L19.5 9.5L9 20H4V15L14.5 4.5Z"/><path d="M12 7L17 12"/></svg>',
  beam: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="7" cy="12" r="4"/><path d="M11 10L22 7M11 12H23M11 14L22 17"/></svg>',
  flight: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M13 2L4 14H12L11 22L20 10H12L13 2Z"/></svg>',
  guard: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3L19 6V12C19 16.5 15.8 20.2 12 21.5C8.2 20.2 5 16.5 5 12V6L12 3Z"/></svg>',
  aura: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2L15 8L21 9L16.5 14L18 21L12 17.5L6 21L7.5 14L3 9L9 8L12 2Z"/></svg>',
  reticle: '<svg viewBox="0 0 40 40" width="38" height="38" fill="none" stroke="currentColor" stroke-width="2"><polygon points="20,3 37,20 20,37 3,20" stroke-opacity="0.85"/><circle cx="20" cy="20" r="3" fill="currentColor"/></svg>',
};

export const stripEmojis = (s) => String(s || '').replace(/\p{Extended_Pictographic}/gu, '').trim();

export function createUiMicroSynth() {
  let ctx = null;
  const playTone = (freqStart, freqEnd, durSec = 0.055, gainPeak = 0.08, type = 'triangle') => {
    try {
      if (typeof window === 'undefined') return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), ctx.currentTime + durSec);
      g.gain.setValueAtTime(gainPeak, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durSec);
      osc.connect(g).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durSec);
    } catch (_) {}
  };
  return {
    hover: () => playTone(520, 680, 0.035, 0.045, 'sine'),
    confirm: () => playTone(440, 880, 0.085, 0.09, 'triangle'),
    back: () => playTone(420, 240, 0.07, 0.07, 'sine'),
  };
}

export function buildAAAStudioUiCss(cfg) {
  return `
    .aaa-ui-layer { position:fixed; inset:0; pointer-events:none; z-index:30; font-family:${cfg.uiFont}; color:#f8fafc; user-select:none; overflow:hidden; }
    .aaa-blade-screen { position:fixed; inset:0; display:flex; align-items:center; justify-content:flex-start; padding-left:5vw; background:linear-gradient(90deg, rgba(5,8,16,0.90) 0%, rgba(5,8,16,0.58) 38%, rgba(5,8,16,0.0) 74%); pointer-events:auto; z-index:45; transition:opacity 0.18s ease; }
    .aaa-blade-col { width:min(410px, 88vw); display:flex; flex-direction:column; gap:12px; }
    .aaa-kicker { font-size:12px; font-weight:800; letter-spacing:0.22em; color:${cfg.primaryAccent}; text-transform:uppercase; }
    .aaa-logo { font-family:${cfg.displayFont}; font-size:clamp(36px, 5vw, 58px); line-height:0.95; letter-spacing:0.03em; text-transform:uppercase; text-shadow:0 6px 28px rgba(4,11,20,0.85); margin-bottom:10px; }
    .aaa-nav-btn { pointer-events:auto; cursor:pointer; display:flex; align-items:center; justify-content:space-between; padding:14px 22px; background:${cfg.surfaceBg}; border:none; border-left:4px solid rgba(248,250,252,0.22); color:#e2e8f0; font-family:${cfg.displayFont}; font-size:19px; letter-spacing:0.06em; text-transform:uppercase; clip-path:${cfg.clipPlate}; transform:skewX(${cfg.skewDeg}); transition:transform 0.12s ease, background 0.12s ease, border-color 0.12s ease; }
    .aaa-nav-btn:hover, .aaa-nav-btn[data-primary="true"] { border-left-color:${cfg.primaryAccent}; background:linear-gradient(90deg, rgba(245,158,11,0.24), rgba(12,18,32,0.92)); color:#f8fafc; transform:skewX(${cfg.skewDeg}) translateX(8px); }
    .aaa-roster-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(78px, 1fr)); gap:10px; margin:6px 0; }
    .aaa-char-tile { pointer-events:auto; cursor:pointer; position:relative; aspect-ratio:1/1; overflow:hidden; background:#0f172a; border:2px solid rgba(248,250,252,0.18); clip-path:${cfg.clipPlate}; transition:transform 0.12s ease, border-color 0.12s ease; }
    .aaa-char-tile img { width:100%; height:100%; object-fit:cover; object-position:center 16%; }
    .aaa-char-tile[data-active="true"] { border-color:${cfg.primaryAccent}; transform:scale(1.06); box-shadow:0 0 18px rgba(245,158,11,0.45); }
    .aaa-stat-bars { display:flex; flex-direction:column; gap:5px; padding:10px 14px; background:${cfg.surfaceBg}; clip-path:${cfg.clipPlate}; }
    .aaa-stat-row { display:grid; grid-template-columns:54px 1fr; align-items:center; gap:8px; font-size:12px; font-weight:700; letter-spacing:0.08em; color:#cbd5e1; }
    .aaa-stat-track { height:6px; background:rgba(248,250,252,0.12); overflow:hidden; }
    .aaa-stat-fill { height:100%; background:${cfg.primaryAccent}; transition:width 0.2s ease; }
    .aaa-hud-fighter { position:fixed; top:18px; left:20px; display:flex; align-items:center; gap:10px; }
    .aaa-hud-rival { position:fixed; top:18px; right:20px; display:flex; flex-direction:row-reverse; align-items:center; gap:10px; }
    .aaa-hud-avatar { width:54px; height:54px; overflow:hidden; border:2px solid ${cfg.primaryAccent}; background:#0f172a; clip-path:${cfg.clipPlate}; flex-shrink:0; }
    .aaa-hud-avatar img { width:100%; height:100%; object-fit:cover; object-position:center 16%; }
    .aaa-hud-gauges { width:clamp(160px, 21vw, 250px); display:flex; flex-direction:column; gap:5px; transform:skewX(${cfg.skewDeg}); }
    .aaa-hud-name { font-family:${cfg.displayFont}; font-size:14px; letter-spacing:0.08em; text-shadow:0 2px 6px rgba(4,11,20,0.9); display:flex; justify-content:space-between; }
    .aaa-bar-shell { position:relative; height:13px; background:rgba(8,12,20,0.82); border:1px solid rgba(248,250,252,0.22); clip-path:${cfg.clipPlate}; overflow:hidden; }
    .aaa-bar-trail { position:absolute; inset:0; width:100%; background:#f8fafc; transition:width 0.45s cubic-bezier(0.22,1,0.36,1); }
    .aaa-bar-hp { position:absolute; inset:0; width:100%; background:${cfg.hpGradient}; transition:width 0.08s linear; }
    .aaa-ki-shell { position:relative; height:7px; width:84%; background:rgba(8,12,20,0.82); border:1px solid rgba(248,250,252,0.16); clip-path:${cfg.clipPlate}; overflow:hidden; }
    .aaa-bar-ki { position:absolute; inset:0; width:50%; background:${cfg.energyGradient}; transition:width 0.08s linear; }
    .aaa-skill-cluster { position:fixed; bottom:18px; right:22px; display:flex; gap:8px; }
    .aaa-skill-icon { position:relative; width:46px; height:46px; background:${cfg.surfaceBg}; border:1px solid rgba(248,250,252,0.22); clip-path:${cfg.clipPlate}; display:flex; align-items:center; justify-content:center; color:#f8fafc; }
    .aaa-keycap { position:absolute; bottom:2px; right:4px; font-size:12px; font-weight:800; color:${cfg.primaryAccent}; letter-spacing:0.04em; }
    .aaa-cd-mask { position:absolute; inset:0; background:rgba(5,8,16,0.82); display:none; align-items:center; justify-content:center; font-size:13px; font-weight:800; color:#fbbf24; }
    .aaa-ctx-prompt { position:fixed; bottom:82px; left:50%; transform:translateX(-50%) skewX(${cfg.skewDeg}); padding:7px 18px; background:rgba(8,12,22,0.86); border:1px solid ${cfg.primaryAccent}; clip-path:${cfg.clipPlate}; font-family:${cfg.displayFont}; font-size:15px; letter-spacing:0.09em; opacity:0; transition:opacity 0.18s ease; pointer-events:none; }
    .aaa-reticle { position:fixed; left:50%; top:50%; transform:translate(-50%,-50%); color:${cfg.secondaryAccent}; opacity:0; transition:opacity 0.12s ease; pointer-events:none; filter:drop-shadow(0 0 6px rgba(56,189,248,0.65)); }
    .aaa-code-input { width:100%; padding:12px 14px; background:rgba(15,23,42,0.95); border:1px solid ${cfg.primaryAccent}; color:#f8fafc; font-family:${cfg.displayFont}; font-size:20px; letter-spacing:0.25em; text-transform:uppercase; text-align:center; outline:none; clip-path:${cfg.clipPlate}; pointer-events:auto; }
    @media (max-width: 600px) {
      .aaa-hud-gauges { width:34vw; }
      .aaa-hud-avatar { width:42px; height:42px; }
      .aaa-skill-cluster { bottom:14px; right:12px; gap:6px; }
      .aaa-skill-icon { width:40px; height:40px; }
    }
  `;
}
