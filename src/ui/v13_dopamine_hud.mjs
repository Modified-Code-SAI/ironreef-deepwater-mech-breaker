// Ironreef v13.0: Dopamine Combat Style/Combo Meter (D -> SSS ABYSSAL),
// Non-Blocking Branching Story Decision Card ([1]/[2]/[3]) & Celebratory Fanfare Banners.
// Strictly inside #hud-safezone, zero emojis, >= 12px text, tabular-nums, zero overlap.

export const V13_HUD_STYLE_ID = 'ironreef-v13-dopamine-hud-styles';

const V13_HUD_CSS = `
.ir-v13-hud { position:absolute; inset:0; pointer-events:none; z-index:47; font-family:'Chakra Petch',system-ui,sans-serif; color:#F2EFE9; display:none; }
.ir-v13-hud[data-visible="true"] { display:block; }
.ir-v13-combo { position:absolute; top:256px; right:18px; width:176px; padding:8px 12px; background:rgba(7,15,28,0.88); border:1px solid rgba(34,211,238,0.42); border-right:4px solid #22D3EE; clip-path:polygon(10px 0,100% 0,100% 100%,0 100%,0 10px); opacity:0; transform:translateX(14px); transition:opacity 180ms ease,transform 180ms cubic-bezier(0.22,1,0.36,1); }
.ir-v13-combo[data-active="true"] { opacity:1; transform:translateX(0); }
.ir-v13-combo-top { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
.ir-v13-grade { font-family:'Orbitron',sans-serif; font-size:28px; font-weight:900; line-height:1; letter-spacing:0.06em; text-shadow:0 0 16px currentColor; }
.ir-v13-mult { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; color:#FDE68A; font-variant-numeric:tabular-nums; }
.ir-v13-title { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.10em; color:#E2E8F0; margin-top:2px; }
.ir-v13-track { height:5px; margin-top:5px; background:rgba(13,10,18,0.92); border:1px solid rgba(255,255,255,0.16); overflow:hidden; }
.ir-v13-fill { height:100%; width:0%; background:#22D3EE; transition:width 80ms linear; }
.ir-v13-act { font-size:12px; color:#99F6E4; margin-top:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-variant-numeric:tabular-nums; }
.ir-v13-streak { position:absolute; top:112px; left:50%; transform:translateX(-50%) scale(0.92); padding:6px 18px; background:rgba(12,16,28,0.92); border:1px solid #F59E0B; border-left:4px solid #F59E0B; border-right:4px solid #F59E0B; font-family:'Orbitron',sans-serif; font-size:14px; font-weight:900; letter-spacing:0.14em; color:#FDE68A; opacity:0; transition:opacity 180ms ease,transform 180ms ease; white-space:nowrap; }
body[data-v15-boss-open="true"] .ir-v13-streak { top:148px; }
.ir-v13-streak[data-open="true"] { opacity:1; transform:translateX(-50%) scale(1); }
.ir-v13-decision { position:absolute; top:176px; left:18px; right:auto; bottom:auto; transform:none; width:min(336px,27vw); padding:10px 13px; background:rgba(6,14,26,0.95); border:1px solid rgba(245,158,11,0.72); border-left:3px solid #F59E0B; pointer-events:auto; display:none; flex-direction:column; gap:6px; box-shadow:0 16px 40px rgba(2,8,18,0.82); }
.ir-v13-decision[data-open="true"] { display:flex; }
.ir-v13-dec-eye { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.12em; color:#FDE68A; }
.ir-v13-dec-prompt { font-size:12.5px; color:#F8FAFC; line-height:1.32; }
.ir-v13-dec-opts { display:flex; flex-direction:column; gap:5px; }
.ir-v13-dec-btn { padding:8px 10px; background:rgba(12,24,42,0.92); border:1px solid rgba(34,211,238,0.42); color:#F8FAFC; text-align:left; cursor:pointer; display:flex; flex-direction:column; gap:3px; font-family:'Chakra Petch',sans-serif; transition:border-color 140ms ease,background 140ms ease; }
.ir-v13-dec-btn:hover { border-color:#F59E0B; background:rgba(245,158,11,0.16); }
.ir-v13-dec-btn strong { font-family:'Orbitron',sans-serif; font-size:12px; color:#67E8F9; }
.ir-v13-dec-btn span { font-size:12px; color:#CBD5E1; }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V13_HUD_STYLE_ID);
  if (!s) { s = document.createElement('style'); s.id = V13_HUD_STYLE_ID; document.head.appendChild(s); }
  s.textContent = V13_HUD_CSS;
}

export function createV13DopamineHud({ mountEl = null, onChooseDecision = () => {} } = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return { setVisible: () => {}, updateCombo: () => {}, showStreakCallout: () => {}, showDecision: () => {}, hideDecision: () => {}, destroy: () => {} };
  }
  injectStyle();
  const el = document.createElement('div');
  el.id = 'ir-v13-dopamine-hud';
  el.className = 'ir-v13-hud';
  el.dataset.visible = 'false';
  el.innerHTML = `
    <div class="ir-v13-combo" id="ir-v13-combo" data-active="false">
      <div class="ir-v13-combo-top">
        <span class="ir-v13-grade" id="ir-v13-grade">D</span>
        <span class="ir-v13-mult" id="ir-v13-mult">1.0X CR/XP</span>
      </div>
      <div class="ir-v13-title" id="ir-v13-title">DIVER · 0 HITS</div>
      <div class="ir-v13-track"><div class="ir-v13-fill" id="ir-v13-fill"></div></div>
      <div class="ir-v13-act" id="ir-v13-act">READY</div>
    </div>
    <div class="ir-v13-streak" id="ir-v13-streak" data-open="false" role="status"></div>
    <div class="ir-v13-decision" id="ir-v13-decision" data-open="false" role="dialog" aria-label="Tactical Story Decision">
      <div class="ir-v13-dec-eye" id="ir-v13-dec-eye">STORY DECISION</div>
      <div class="ir-v13-dec-prompt" id="ir-v13-dec-prompt"></div>
      <div class="ir-v13-dec-opts" id="ir-v13-dec-opts"></div>
    </div>
  `;
  mountEl.appendChild(el);

  const refs = {
    combo: el.querySelector('#ir-v13-combo'),
    grade: el.querySelector('#ir-v13-grade'),
    mult: el.querySelector('#ir-v13-mult'),
    title: el.querySelector('#ir-v13-title'),
    fill: el.querySelector('#ir-v13-fill'),
    act: el.querySelector('#ir-v13-act'),
    streak: el.querySelector('#ir-v13-streak'),
    decBox: el.querySelector('#ir-v13-decision'),
    decEye: el.querySelector('#ir-v13-dec-eye'),
    decPrompt: el.querySelector('#ir-v13-dec-prompt'),
    decOpts: el.querySelector('#ir-v13-dec-opts'),
  };

  let streakRem = 0;
  let activeDecisionId = null;
  let lastComboKey = '';

  function showDecision(decisionSpec) {
    if (!decisionSpec) { hideDecision(); return; }
    if (activeDecisionId === decisionSpec.id) return;
    activeDecisionId = decisionSpec.id;
    refs.decEye.textContent = `STORY DECISION · ${decisionSpec.title}`;
    refs.decPrompt.textContent = decisionSpec.prompt;
    refs.decOpts.innerHTML = decisionSpec.options.map((opt, idx) =>
      `<button class="ir-v13-dec-btn" type="button" data-dec-opt="${opt.id}"><strong>[${idx + 1}] ${opt.label}</strong><span>${opt.sub}</span></button>`
    ).join('');
    for (const b of refs.decOpts.querySelectorAll('[data-dec-opt]')) {
      b.addEventListener('click', () => {
        const oid = b.dataset.decOpt;
        const did = activeDecisionId;
        hideDecision();
        onChooseDecision(did, oid);
      });
    }
    refs.decBox.dataset.open = 'true';
    if (document.body?.dataset) document.body.dataset.v13DecisionOpen = 'true';
  }

  function hideDecision() {
    activeDecisionId = null;
    refs.decBox.dataset.open = 'false';
    if (document.body?.dataset) document.body.dataset.v13DecisionOpen = 'false';
  }

  const onKey = (ev) => {
    if (!activeDecisionId || el.dataset.visible !== 'true') return;
    const idx = ev.code === 'Digit1' ? 0 : ev.code === 'Digit2' ? 1 : ev.code === 'Digit3' ? 2 : -1;
    if (idx < 0) return;
    const btn = refs.decOpts.querySelectorAll('[data-dec-opt]')[idx];
    if (btn) btn.click();
  };
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKey);

  return {
    setVisible(vis) { el.dataset.visible = String(Boolean(vis)); },
    updateCombo(tier, comboState, dt = 0.016) {
      if (streakRem > 0) {
        streakRem = Math.max(0, streakRem - dt);
        if (streakRem <= 0 && refs.streak.dataset.open !== 'false') refs.streak.dataset.open = 'false';
      }
      const active = Boolean(tier && comboState && (comboState.score || 0) > 5);
      const cKey = active ? `${tier.grade}|${tier.mult}|${tier.title}|${comboState.comboCount || 0}|${Math.round((tier.progress01 || 0) * 100)}|${tier.colorHex || ''}|${comboState.lastActionLabel || ''}` : 'off';
      if (cKey === lastComboKey) return;
      lastComboKey = cKey;
      refs.combo.dataset.active = String(active);
      if (!active) return;
      refs.combo.style.borderRightColor = tier.colorHex || '#22D3EE';
      refs.grade.style.color = tier.colorHex || '#22D3EE';
      refs.grade.textContent = tier.grade;
      refs.mult.textContent = `${tier.mult.toFixed(2).replace(/\.00$/, '.0')}X CR/XP`;
      refs.title.textContent = `${tier.title} · ${comboState.comboCount || 0} CHAIN`;
      refs.fill.style.width = `${Math.round((tier.progress01 || 0) * 100)}%`;
      refs.fill.style.background = tier.colorHex || '#22D3EE';
      refs.act.textContent = comboState.lastActionLabel || 'COMBAT ACTIVE';
    },
    showStreakCallout(text, colorHex = '#F59E0B', durSec = 2.4) {
      if (!text) return;
      refs.streak.textContent = text;
      refs.streak.style.borderColor = colorHex;
      refs.streak.dataset.open = 'true';
      streakRem = durSec;
    },
    showDecision,
    hideDecision,
    destroy() {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
