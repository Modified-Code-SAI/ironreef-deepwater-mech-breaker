// Ironreef v11.0: Suit Pressure Hull Upgrade Card (Mk I 350m -> Mk V 2,000m).
// Embedded cleanly inside the Hangar tab of v8_command_deck.mjs so players upgrade their suit
// with Salvage Bank credits to descend safely down to the -1,850m Hadopelagic Void.

import {
  SUIT_PRESSURE_TIERS,
  getNextSuitPressureSpec,
  getSuitPressureSpec,
} from '../sim/v11_abyss_and_suit.mjs';

export function buildSuitUpgradeCardHtml({
  suitPressureTier = 1,
  frameBonusM = 0,
  salvageBank = 0,
} = {}) {
  const cur = getSuitPressureSpec(suitPressureTier);
  const next = getNextSuitPressureSpec(cur.tier);
  const effDepth = cur.ratedDepthM + (Number(frameBonusM) || 0);
  const canAfford = next ? (Number(salvageBank) || 0) >= next.cost : false;

  const chips = SUIT_PRESSURE_TIERS.map((t) => {
    const active = cur.tier >= t.tier;
    const isCurrent = cur.tier === t.tier;
    return `<div class="ir-v8-depth-chip" data-active="${active}" title="${t.zoneUnlock}" style="${isCurrent ? 'box-shadow:0 0 10px rgba(245,158,11,0.28);' : ''}">MK ${t.tier}<br/>${t.ratedDepthM}M</div>`;
  }).join('');

  const btnHtml = next
    ? `<button class="ir-v8-bell-btn" id="ir-v11-upgrade-suit-btn" data-suit-upgrade="true" ${canAfford ? '' : 'disabled'} type="button" style="width:100%;margin-top:8px;">UPGRADE TO MK ${next.tier} (${next.ratedDepthM}M) · ${next.cost} CR</button>
       <div style="font-size:12px;color:${canAfford ? '#67E8F9' : '#94A3B8'};margin-top:4px;">Unlocks: ${next.zoneUnlock} · Bank: ${Math.round(salvageBank)} CR</div>`
    : `<div style="font-size:12px;color:#5EEAD4;margin-top:8px;font-weight:700;">MAX PRESSURE RATING ACHIEVED · ABYSSAL FLOOR UNLOCKED</div>`;

  const depthHdr = frameBonusM > 0
    ? `SUIT DEPTH RATING · ${effDepth}M MAX (${cur.ratedDepthM}M MK ${cur.tier} + ${frameBonusM}M BONUS)`
    : `SUIT DEPTH RATING · ${effDepth}M MAX (${cur.label})`;
  return `<div class="ir-v8-j-card">
    <div class="ir-v8-j-sub">${depthHdr}</div>
    <div class="ir-v8-depth-tiers" style="grid-template-columns:repeat(5,1fr);gap:5px;">${chips}</div>
    ${btnHtml}
  </div>`;
}

export function bindSuitUpgradeButton(containerEl, onUpgradeSuit) {
  if (!containerEl || typeof onUpgradeSuit !== 'function') return;
  const btn = containerEl.querySelector('[data-suit-upgrade="true"]');
  if (btn) {
    btn.addEventListener('click', () => {
      onUpgradeSuit();
    });
  }
}
