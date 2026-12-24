// Ironreef v15.0: Dedicated AAA Boss Health + 150ms Ghost Bar + Stagger Resonance Meter
// & Dynamic Peripheral Visor Vignette (Low-HP Pulse, Overdrive/S-Rank Shimmer, Parry Flash).
// Mounted inside #hud-safezone, zero emojis, >= 12px text, strictly <= 280 LOC.

export const V15_BOSS_HUD_STYLE_ID = 'ironreef-v15-boss-hud-styles';

const BOSS_DISPLAY_NAMES = Object.freeze({
  kraken_core: 'AEGIS KRAKEN-CORE',
  charybdis_leviathan: 'CHARYBDIS · ABYSSAL LEVIATHAN',
});

const V15_HUD_CSS = `
.ir-v15-boss { position:absolute; top:56px; left:50%; transform:translateX(-50%); width:min(456px,calc(100vw - 760px)); min-width:332px; pointer-events:none; z-index:47; display:none; flex-direction:column; gap:4px; padding:8px 14px 9px; background:linear-gradient(180deg,rgba(6,14,26,0.92),rgba(4,10,20,0.84)); border:1px solid rgba(244,63,94,0.62); border-top:2px solid #F43F5E; box-shadow:0 10px 28px rgba(2,8,18,0.72); font-family:'Chakra Petch',system-ui,sans-serif; }
.ir-v15-boss[data-open="true"] { display:flex; }
#ir-boss-bar { display:none !important; }
body[data-v15-boss-open="true"] #ir-world-markers { display:none !important; }
body[data-v14-cinema="true"] .ir-v15-boss { opacity:0 !important; }
.ir-v15-boss-head { display:flex; justify-content:space-between; align-items:baseline; gap:10px; }
.ir-v15-boss-name { font-family:'Orbitron',sans-serif; font-size:13px; font-weight:900; letter-spacing:0.12em; color:#FFF1F2; text-shadow:0 0 12px rgba(244,63,94,0.45); }
.ir-v15-boss-meta { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.08em; color:#FDE68A; font-variant-numeric:tabular-nums; }
.ir-v15-hp-track { position:relative; height:10px; background:rgba(15,23,42,0.95); border:1px solid rgba(244,63,94,0.42); overflow:hidden; }
.ir-v15-hp-ghost { position:absolute; inset:0 auto 0 0; width:100%; background:#FDE047; transition:width 240ms ease-out; }
.ir-v15-hp-fill { position:absolute; inset:0 auto 0 0; width:100%; background:linear-gradient(90deg,#BE123C 0%,#F43F5E 65%,#FB7185 100%); transition:width 90ms linear; }
.ir-v15-stag-row { display:flex; align-items:center; gap:8px; }
.ir-v15-stag-lbl { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.08em; color:#67E8F9; white-space:nowrap; }
.ir-v15-stag-track { flex:1; height:5px; background:rgba(15,23,42,0.92); border:1px solid rgba(34,211,238,0.34); overflow:hidden; }
.ir-v15-stag-fill { height:100%; width:0%; background:linear-gradient(90deg,#0891B2,#22D3EE,#FDE047); transition:width 90ms linear; }
.ir-v15-vignette { position:fixed; inset:0; pointer-events:none; z-index:19; opacity:0; transition:opacity 180ms ease; }
.ir-v15-vignette[data-mode="low_hp"] { opacity:1; box-shadow:inset 0 0 110px rgba(225,29,72,0.46),inset 0 0 38px rgba(244,63,94,0.28); }
.ir-v15-vignette[data-mode="overdrive"] { opacity:1; box-shadow:inset 0 0 96px rgba(34,211,238,0.34),inset 0 0 30px rgba(245,158,11,0.24); }
.ir-v15-vignette[data-mode="parry"] { opacity:1; box-shadow:inset 0 0 88px rgba(251,191,36,0.42); }
.ir-v15-vignette[data-mode="style_s"] { opacity:0.85; box-shadow:inset 0 0 72px rgba(245,158,11,0.20),inset 0 0 26px rgba(34,211,238,0.16); }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V15_BOSS_HUD_STYLE_ID);
  if (!s) { s = document.createElement('style'); s.id = V15_BOSS_HUD_STYLE_ID; document.head.appendChild(s); }
  s.textContent = V15_HUD_CSS;
}

export function createV15BossHudAndVignette({ mountEl = null } = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return { setVisible: () => {}, triggerParryFlash: () => {}, update: () => {}, destroy: () => {} };
  }
  injectStyle();

  const bossEl = document.createElement('div');
  bossEl.className = 'ir-v15-boss';
  bossEl.id = 'ir-v15-boss-bar';
  bossEl.dataset.open = 'false';
  bossEl.innerHTML = `
    <div class="ir-v15-boss-head">
      <span class="ir-v15-boss-name" id="ir-v15-b-name">BOSS</span>
      <span class="ir-v15-boss-meta" id="ir-v15-b-meta">PHASE I · 100%</span>
    </div>
    <div class="ir-v15-hp-track">
      <div class="ir-v15-hp-ghost" id="ir-v15-b-ghost"></div>
      <div class="ir-v15-hp-fill" id="ir-v15-b-fill"></div>
    </div>
    <div class="ir-v15-stag-row">
      <span class="ir-v15-stag-lbl" id="ir-v15-b-stag-lbl">STAGGER</span>
      <div class="ir-v15-stag-track"><div class="ir-v15-stag-fill" id="ir-v15-b-stag"></div></div>
    </div>
  `;
  mountEl.appendChild(bossEl);

  const vigEl = document.createElement('div');
  vigEl.className = 'ir-v15-vignette';
  vigEl.id = 'ir-v15-vignette';
  vigEl.dataset.mode = 'none';
  document.body.appendChild(vigEl);

  const refs = {
    name: bossEl.querySelector('#ir-v15-b-name'),
    meta: bossEl.querySelector('#ir-v15-b-meta'),
    ghost: bossEl.querySelector('#ir-v15-b-ghost'),
    fill: bossEl.querySelector('#ir-v15-b-fill'),
    stagLbl: bossEl.querySelector('#ir-v15-b-stag-lbl'),
    stag: bossEl.querySelector('#ir-v15-b-stag'),
  };

  let visible = false;
  let parryFlashRem = 0;
  let lastBossKey = '';
  let lastVigMode = 'none';
  let ghostPct = 100;

  function findActiveBoss(state, lp) {
    if (!lp?.pos || !Array.isArray(state?.enemies)) return null;
    let best = null, bestDist = 92;
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e?.alive || !e.pos) continue;
      const isBoss = e.archetype === 'kraken_core' || e.archetype === 'charybdis_leviathan' || String(e.id || '').startsWith('apex_') || String(e.id || '').startsWith('boss_');
      if (!isBoss) continue;
      if (Math.abs(e.pos[1] - lp.pos[1]) > 90) continue;
      const d = Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]);
      if (d < bestDist) { bestDist = d; best = e; }
    }
    return best;
  }

  return {
    setVisible(vis) {
      visible = Boolean(vis);
      if (!visible) {
        lastBossKey = '';
        bossEl.dataset.open = 'false';
        if (document.body?.dataset) { document.body.dataset.v15BossOpen = 'false'; document.body.dataset.v15BossName = ''; }
        vigEl.dataset.mode = 'none';
        lastVigMode = 'none';
      }
    },
    triggerParryFlash() { parryFlashRem = 0.28; },
    update({ dt = 0.016, state = null, player = null, styleScore = 0, highVisibility = false } = {}) {
      if (!visible || !player) return;

      // 1. Dedicated Boss Health & Stagger Resonance Bar
      const boss = findActiveBoss(state, player);
      if (boss) {
        const hpPct = Math.max(0, Math.min(100, Math.round(((boss.hp || 0) / Math.max(1, boss.maxHp || 1)) * 100)));
        const resPct = boss.staggerTimer > 0
          ? 100
          : Math.max(0, Math.min(100, Math.round(((boss.resonance || 0) / Math.max(1, boss.staggerThreshold || 100)) * 100)));
        if (ghostPct > hpPct) ghostPct = Math.max(hpPct, ghostPct - dt * 36);
        else ghostPct = hpPct;

        const title = boss.displayName || BOSS_DISPLAY_NAMES[boss.archetype] || 'APEX LEVIATHAN';
        const phaseRoman = ['I', 'II', 'III'][Math.max(0, Math.min(2, (boss.phase || 1) - 1))] || 'I';
        const mutTag = boss.mutator ? ` · ${String(boss.mutator).replace(/_/g, ' ').toUpperCase()}` : '';
        const metaTxt = `PHASE ${phaseRoman}${mutTag} · ${hpPct}%`;
        const stagTxt = boss.staggerTimer > 0 ? 'STAGGERED — RIP [RMB]!' : `STAGGER ${resPct}%`;
        const key = `${title}|${metaTxt}|${hpPct}|${Math.round(ghostPct)}|${stagTxt}`;
        if (key !== lastBossKey) {
          lastBossKey = key;
          bossEl.dataset.open = 'true';
          if (document.body?.dataset) { document.body.dataset.v15BossOpen = 'true'; document.body.dataset.v15BossName = title; }
          if (refs.name) refs.name.textContent = title;
          if (refs.meta) refs.meta.textContent = metaTxt;
          if (refs.fill) refs.fill.style.width = `${hpPct}%`;
          if (refs.ghost) refs.ghost.style.width = `${Math.round(ghostPct)}%`;
          if (refs.stag) refs.stag.style.width = `${resPct}%`;
          if (refs.stagLbl) {
            refs.stagLbl.textContent = stagTxt;
            refs.stagLbl.style.color = boss.staggerTimer > 0 ? '#FDE047' : '#67E8F9';
          }
        }
      } else if (lastBossKey !== '') {
        lastBossKey = '';
        bossEl.dataset.open = 'false';
        if (document.body?.dataset) { document.body.dataset.v15BossOpen = 'false'; document.body.dataset.v15BossName = ''; }
        ghostPct = 100;
      }

      // 2. Dynamic Peripheral Visor Vignette (center 86% untouched)
      if (parryFlashRem > 0) parryFlashRem = Math.max(0, parryFlashRem - dt);
      let vMode = 'none';
      if (!highVisibility) {
        const hpRatio = (player.hp || 0) / Math.max(1, player.maxHp || 1000);
        if (parryFlashRem > 0) vMode = 'parry';
        else if (hpRatio < 0.30 && player.alive) vMode = 'low_hp';
        else if ((player.overdriveTimer || 0) > 0) vMode = 'overdrive';
        else if (styleScore >= 480) vMode = 'style_s';
      }
      if (vMode !== lastVigMode) {
        lastVigMode = vMode;
        vigEl.dataset.mode = vMode;
      }
    },
    destroy() { bossEl.remove(); vigEl.remove(); },
  };
}
