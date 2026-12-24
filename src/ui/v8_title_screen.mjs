// Ironreef v8.0 "Abyssal Odyssey" — Flagship Uncluttered Title Screen (Plate 04 Design).
// Full-bleed live sunlit Dry-Dock & coral-reef vista on right 62%; minimal frosted obsidian-glass
// menu column on left 34% with prominent amber CONTINUE EXPEDITION CTA & clean nav links.

import { t } from '../i18n/index.mjs';

export const V8_TITLE_STYLE_ID = 'ironreef-v8-title-styles';

const TITLE_CSS = `
.ir-v8-title { position:fixed; top:0; bottom:0; left:50%; transform:translateX(-50%); width:min(100vw,calc(100vh * 16 / 9)); pointer-events:none; z-index:48; font-family:'Chakra Petch',system-ui,sans-serif; color:#F2EFE9; }
.ir-v8-title-col { pointer-events:auto; position:absolute; top:0; inset-inline-start:0; bottom:0; width:min(460px,36%); min-width:300px; padding:clamp(36px,7vh,88px) clamp(28px,3.2vw,52px); box-sizing:border-box; display:flex; flex-direction:column; justify-content:center; gap:20px; background:linear-gradient(90deg,rgba(4,12,24,0.92) 0%,rgba(5,15,28,0.80) 56%,rgba(5,15,28,0.28) 82%,rgba(5,15,28,0.0) 100%); }
.ir-v8-wordmark { font-family:'Orbitron',sans-serif; font-size:clamp(36px,4.2vw,56px); font-weight:900; letter-spacing:0.14em; line-height:0.95; color:#F5F8FB; text-shadow:0 0 28px rgba(34,211,238,0.34); }
.ir-v8-subtitle { display:flex; align-items:center; gap:8px; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.32em; color:#67E8F9; margin-top:-12px; }
.ir-v8-sub-dot { width:7px; height:7px; border-radius:50%; background:#22D3EE; box-shadow:0 0 10px #22D3EE; animation:irV8Ping 2.2s ease-in-out infinite; flex-shrink:0; }
@keyframes irV8Ping { 0%,100% { opacity:0.65; transform:scale(0.95); } 50% { opacity:1; transform:scale(1.25); } }
.ir-v8-accent-rule { width:58px; height:2px; background:linear-gradient(90deg,#F59E0B 0%,rgba(34,211,238,0.45) 100%); margin-top:-6px; }
.ir-v8-cta { position:relative; width:100%; padding:15px 20px; background:linear-gradient(135deg,#F59E0B 0%,#D97706 100%); border:1px solid #FDE68A; color:#09111E; font-family:'Orbitron',sans-serif; font-size:14px; font-weight:900; letter-spacing:0.12em; cursor:pointer; clip-path:polygon(12px 0%,100% 0%,100% calc(100% - 12px),calc(100% - 12px) 100%,0% 100%,0% 12px); box-shadow:0 10px 28px rgba(245,158,11,0.32); transition:transform 140ms cubic-bezier(0.4,0,0.2,1),filter 140ms ease; text-align:left; display:flex; flex-direction:column; gap:3px; }
.ir-v8-cta:hover { transform:translateX(4px) scale(1.02); filter:brightness(1.08); }
.ir-v8-cta:active { transform:translateX(2px) scale(0.98); }
.ir-v8-cta-sub { font-family:'Chakra Petch',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.07em; color:#1C1917; opacity:0.94; }
.ir-v8-nav { display:flex; flex-direction:column; gap:4px; margin-top:4px; }
.ir-v8-link { background:transparent; border:none; border-left:2px solid transparent; padding:10px 14px; text-align:left; color:#E2E8F0; font-family:'Orbitron',sans-serif; font-size:13px; font-weight:700; letter-spacing:0.14em; cursor:pointer; transition:color 140ms ease,border-color 140ms ease,transform 140ms ease,background 140ms ease; }
.ir-v8-link:hover,.ir-v8-link:focus-visible { color:#F2EFE9; border-left-color:#22D3EE; background:rgba(34,211,238,0.10); transform:translateX(5px); outline:none; }
.ir-v8-foot { margin-top:auto; font-size:12px; letter-spacing:0.09em; color:#CBD5E1; font-variant-numeric:tabular-nums; }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V8_TITLE_STYLE_ID);
  if (!s) {
    s = document.createElement('style');
    s.id = V8_TITLE_STYLE_ID;
    document.head.appendChild(s);
  }
  s.textContent = TITLE_CSS;
}

export function createV8TitleScreen({
  mountEl = null,
  onContinue = () => {},
  onNewCampaign = () => {},
  onOpenHangar = () => {},
  onOpenMultiplayer = () => {},
  onOpenSettings = () => {},
  onHover = () => {},
} = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return { setVisible: () => {}, updateSummary: () => {}, destroy: () => {} };
  }
  injectStyle();

  const el = document.createElement('div');
  el.className = 'ir-v8-title';
  el.id = 'ir-v8-title-screen';
  el.innerHTML = `
    <div class="ir-v8-title-col">
      <div class="ir-v8-wordmark">IRONREEF</div>
      <div class="ir-v8-subtitle"><span class="ir-v8-sub-dot" aria-hidden="true"></span>ABYSSAL ODYSSEY</div>
      <div class="ir-v8-accent-rule" aria-hidden="true"></div>
      <button class="ir-v8-cta" id="ir-v8-btn-continue" type="button" data-primary="true">
        <span id="ir-v8-cta-label">${t('v8.continue')}</span>
        <span class="ir-v8-cta-sub" id="ir-v8-cta-sub">ACT I · FIRST LIGHT ON THE SHELF · -24M</span>
      </button>
      <nav class="ir-v8-nav" aria-label="Main Menu">
        <button class="ir-v8-link" id="ir-v8-btn-new" type="button">${t('v8.newCampaign')}</button>
        <button class="ir-v8-link" id="ir-v8-btn-hangar" type="button">${t('v8.hangar')}</button>
        <button class="ir-v8-link" id="ir-v8-btn-mp" type="button">${t('v8.multiplayer')}</button>
        <button class="ir-v8-link" id="ir-v8-btn-settings" type="button">${t('options.title')}</button>
      </nav>
      <div class="ir-v8-foot" id="ir-v8-foot">PILOT RANK 1 · 450 CR</div>
    </div>
  `;
  mountEl.appendChild(el);

  const bind = (id, fn) => {
    const b = el.querySelector(id);
    if (!b) return;
    b.addEventListener('pointerenter', () => onHover());
    b.addEventListener('click', () => fn());
  };
  bind('#ir-v8-btn-continue', onContinue);
  bind('#ir-v8-btn-new', onNewCampaign);
  bind('#ir-v8-btn-hangar', onOpenHangar);
  bind('#ir-v8-btn-mp', onOpenMultiplayer);
  bind('#ir-v8-btn-settings', onOpenSettings);

  let lastVis = null;
  let lastSummaryKey = '';
  const lblEl = el.querySelector('#ir-v8-cta-label');
  const subEl = el.querySelector('#ir-v8-cta-sub');
  const footEl = el.querySelector('#ir-v8-foot');
  const newBtnEl = el.querySelector('#ir-v8-btn-new');

  return {
    setVisible(vis) {
      const next = Boolean(vis);
      if (next === lastVis) return;
      lastVis = next;
      el.style.display = next ? 'block' : 'none';
    },
    updateSummary({ hasProgress = true, missionLine = 'ACT I · FIRST LIGHT ON THE SHELF · -24M', rankLine = 'PILOT RANK 1 · 450 CR' } = {}) {
      const key = `${hasProgress ? 1 : 0}|${missionLine}|${rankLine}`;
      if (key === lastSummaryKey) return;
      lastSummaryKey = key;
      if (lblEl) lblEl.textContent = t(hasProgress ? 'v8.continue' : 'v8.startCampaign');
      if (newBtnEl) newBtnEl.style.display = hasProgress ? '' : 'none';
      if (subEl) subEl.textContent = missionLine;
      if (footEl) footEl.textContent = rankLine;
    },
    destroy() {
      el.remove();
    },
  };
}
