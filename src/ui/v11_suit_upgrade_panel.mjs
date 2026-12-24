// Ironreef v16.0: Suit Pressure Hull Upgrade Track (Mk I 350m -> Mk V 2,000m) (<= 350 LOC).
// Visual progression track with ore/credit requirement pills. Zero emojis, >= 12px.

import {
  SUIT_PRESSURE_TIERS,
  getNextSuitPressureSpec,
  getSuitPressureSpec,
} from '../sim/v11_abyss_and_suit.mjs';
import { V16_SUIT_REQUIREMENTS, checkV16SuitUpgradeGate } from '../sim/v16_explorer_economy.mjs';

const ORE_SHORT = { coral_quartz: 'Q', scrap_titanium: 'T', abyssal_cobalt: 'C', hadal_voidcrystal: 'V' };

export function buildSuitUpgradeCardHtml({
  suitPressureTier = 1,
  frameBonusM = 0,
  salvageBank = 0,
  v16Ores = null,
  v8Campaign = null,
} = {}) {
  const cur = getSuitPressureSpec(suitPressureTier);
  const next = getNextSuitPressureSpec(cur.tier);
  const effDepth = cur.ratedDepthM + (Number(frameBonusM) || 0);
  const gate = next && v16Ores ? checkV16SuitUpgradeGate({ salvageBank }, v8Campaign, v16Ores, next.tier) : null;
  const nextReq = next ? V16_SUIT_REQUIREMENTS[next.tier] : null;
  const nextCredits = nextReq ? nextReq.credits : (next?.cost || 0);
  const canAfford = gate ? gate.ok : (next ? (Number(salvageBank) || 0) >= nextCredits : false);
  const roman = ['I', 'II', 'III', 'IV', 'V'];

  const chips = SUIT_PRESSURE_TIERS.map((t, idx) => {
    const active = cur.tier >= t.tier;
    const isCurrent = cur.tier === t.tier;
    const r = V16_SUIT_REQUIREMENTS[t.tier];
    const reqTag = r ? `${r.credits} CR` : (t.cost > 0 ? `${t.cost} CR` : 'BASE');
    return `<div class="ir-v8-depth-chip" data-active="${active}" title="${t.zoneUnlock}" style="padding:6px 4px;${isCurrent ? 'box-shadow:0 0 12px rgba(245,158,11,0.34);' : ''}">
      <div style="font-weight:800;">MK ${roman[idx] || t.tier}</div>
      <div style="font-size:12px;color:${active ? '#67E8F9' : '#8FA7B5'};">${t.ratedDepthM}M</div>
      <div style="font-size:12px;color:${active ? '#5EEAD4' : '#FDE68A'};margin-top:2px;">${active ? 'READY' : reqTag}</div>
    </div>`;
  }).join('');

  const oreTxt = nextReq ? Object.entries(nextReq.ores).map(([k, v]) => `${v}${ORE_SHORT[k] || k[0].toUpperCase()}`).join(' + ') : '';
  const reqSummary = nextReq ? `${nextCredits} CR · ${oreTxt} · ${nextReq.minPoisOrCaves} POIs` : `${nextCredits} CR`;
  const missNote = gate && !gate.ok && gate.missing?.[0] ? `Need: ${gate.missing[0].label} (${Math.round(gate.missing[0].have)}/${gate.missing[0].need})` : `Unlocks: ${next?.zoneUnlock || ''}`;
  const btnHtml = next
    ? `<button class="ir-v8-bell-btn" id="ir-v11-upgrade-suit-btn" data-suit-upgrade="true" ${canAfford ? '' : 'disabled'} type="button" style="width:100%;margin-top:8px;">UPGRADE MK ${roman[next.tier - 1] || next.tier} (${next.ratedDepthM}M) · ${reqSummary}</button>
       <div style="font-size:12px;color:${canAfford ? '#67E8F9' : '#8FA7B5'};margin-top:4px;">${missNote} · Bank: ${Math.round(salvageBank)} CR</div>`
    : `<div style="font-size:12px;color:#5EEAD4;margin-top:8px;font-weight:700;">MAX PRESSURE RATING ACHIEVED · ABYSSAL FLOOR UNLOCKED</div>`;

  const depthHdr = frameBonusM > 0
    ? `SUIT PRESSURE TRACK · ${effDepth}M MAX (${cur.ratedDepthM}M MK ${cur.tier} + ${frameBonusM}M)`
    : `SUIT PRESSURE TRACK · ${effDepth}M MAX (${cur.label})`;
  return `<div class="ir-v8-j-card">
    <div class="ir-v8-j-sub">${depthHdr}</div>
    <div class="ir-v8-depth-tiers" style="grid-template-columns:repeat(5,1fr);gap:5px;">${chips}</div>
    ${btnHtml}
  </div>`;
}

export function bindSuitUpgradeButton(containerEl, onUpgradeSuit) {
  if (!containerEl || typeof onUpgradeSuit !== 'function') return;
  const btn = containerEl.querySelector('[data-suit-upgrade="true"]');
  if (btn) btn.addEventListener('click', () => onUpgradeSuit());
}
