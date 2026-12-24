// Ironreef v12.0: Complete Mech Suit Advancement Hangar UI.
// Hosts Frame Selector + Mastery Rank XP, Suit Pressure Mk I-V, 5 Core Mech Systems (0->5),
// Chassis Evolutions, Signature Modules, Arsenal Blueprint Crafting & 6 Liveries. Zero Emojis.

import { FRAME_MODULES, MECH_FRAMES, MECH_LIVERIES } from '../sim/constants.mjs';
import { V8_ORDNANCE_WEAPONS, V8_PRIMARY_WEAPONS } from '../sim/v8_weapon_ballistics.mjs';
import {
  V12_CORE_SYSTEMS,
  V12_CORE_SYSTEM_ORDER,
  V12_WEAPON_CRAFT_COSTS,
  computeFrameMasteryRank,
  computeMechAdvancementModifiers,
  normalizeCoreUpgrades,
} from '../sim/v12_mech_advancements.mjs';
import { V16_CORE_ORE_REQUIREMENTS, checkV16CoreUpgradeGate, computeV16CoreCost } from '../sim/v16_explorer_economy.mjs';
import { bindSuitUpgradeButton, buildSuitUpgradeCardHtml } from './v11_suit_upgrade_panel.mjs';

const ROLE_INFO = Object.freeze({
  breaker: ['ASSAULT BREAKER', 'Fast balanced harpoon fighter · Dual rapid cooling'],
  goliath: ['AEGIS GOLIATH', 'Heavy armored siege mech · Extra crush-depth hull'],
  specter: ['SPECTER RECON', 'Agile precision interceptor · Long lock & slingshot'],
});

function buildWeaponIcon(id) {
  if (id === 'thermal_plasma_lance') return '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 8h24l8-3-8-3H2v6z"/><path d="M6 12h16"/></svg>';
  if (id === 'rail_flechette') return '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 8h32M4 5h16M4 11h16"/><circle cx="32" cy="8" r="2"/></svg>';
  if (id === 'acoustic_torpedo') return '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h20l8 3-8 3H4V5z"/><path d="M2 3l3 2M2 13l3-2"/></svg>';
  if (id === 'depth_charge_mortar') return '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><rect x="10" y="3" width="16" height="10" rx="2"/><path d="M6 8h4M26 8h4M15 3v10M21 3v10"/></svg>';
  if (id === 'emp_shock_mine') return '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="8" r="5"/><path d="M18 1v2M18 13v2M11 8h-3M28 8h-3"/></svg>';
  return '<svg width="36" height="16" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="16" height="8"/><path d="M18 6h14M18 10h14"/></svg>';
}

export function buildV12HangarHtml(snap = {}) {
  const v8 = snap.v8Campaign || {};
  const prof = snap.profile || {};
  const frameId = snap.selectedFrameId || 'breaker';
  const bank = Math.max(0, Math.round(Number(v8.salvage ?? prof.salvageBank ?? 0)));
  const upgrades = normalizeCoreUpgrades(prof.upgrades);
  const suitTier = Math.max(1, Math.min(5, Math.floor(Number(v8.suitPressureTier || prof.suitPressureTier || 1))));
  const masteryXpMap = prof.frameMasteryXp || {};
  const mastery = computeFrameMasteryRank(masteryXpMap[frameId] || 0, frameId);
  const unlockedMods = prof.unlockedMods || {};
  const eqModId = prof.equippedModByFrame?.[frameId] || null;
  const mods = computeMechAdvancementModifiers(frameId, upgrades, masteryXpMap, eqModId ? [eqModId] : [], suitTier);
  const eq = snap.equippedWeapons || { primary: 'twin_autocannon', ordnance: 'acoustic_torpedo' };
  const unlockedWeaps = new Set(v8.unlockedWeaponIds || ['twin_autocannon', 'acoustic_torpedo']);
  const [roleTitle, roleDesc] = ROLE_INFO[frameId] || ROLE_INFO.breaker;

  const v16Ores = snap.v16Ores || v8.v16Inventory || {};
  const ORE_SHORT = { coral_quartz: 'Q', scrap_titanium: 'T', abyssal_cobalt: 'C', hadal_voidcrystal: 'V' };
  const coreRowsHtml = V12_CORE_SYSTEM_ORDER.map((sysId) => {
    const spec = V12_CORE_SYSTEMS[sysId];
    const tier = upgrades[sysId] || 0;
    const isMax = tier >= spec.maxTier;
    const cost = computeV16CoreCost(sysId, tier);
    const oreReqs = V16_CORE_ORE_REQUIREMENTS[tier + 1] || {};
    const oreTag = Object.entries(oreReqs).map(([k, v]) => `+${v}${ORE_SHORT[k] || k[0].toUpperCase()}`).join(' ');
    const gate = !isMax ? checkV16CoreUpgradeGate({ salvageBank: bank, upgrades }, sysId, v16Ores) : null;
    const canBuy = Boolean(gate?.ok);
    const pips = Array.from({ length: spec.maxTier }, (_, i) =>
      `<span style="display:inline-block;width:14px;height:6px;background:${i < tier ? '#F59E0B' : 'rgba(148,163,184,0.22)'};border:1px solid rgba(255,255,255,0.18);"></span>`
    ).join('');
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:5px 0;border-bottom:1px solid rgba(148,163,184,0.16);">
      <div style="min-width:0;flex:1;">
        <div style="display:flex;align-items:center;gap:8px;">
          <strong style="font-family:Orbitron,sans-serif;font-size:12px;color:#F8FAFC;">${spec.label}</strong>
          <span style="display:inline-flex;gap:3px;">${pips}</span>
        </div>
        <div style="font-size:12px;color:#67E8F9;margin-top:1px;">${spec.gainText}</div>
      </div>
      ${isMax
        ? '<span style="font-family:Orbitron,sans-serif;font-size:12px;color:#5EEAD4;font-weight:700;">MAX</span>'
        : `<button class="ir-v8-bell-btn" data-core-up="${sysId}" ${canBuy ? '' : 'disabled'} type="button" style="flex-shrink:0;padding:4px 9px;">UP ${cost} CR${oreTag ? ` ${oreTag}` : ''}</button>`}
    </div>`;
  }).join('');

  const evoHtml = mastery.allEvolutions.map((ev) => {
    const unlocked = mastery.rank >= ev.rank;
    return `<div style="display:flex;justify-content:space-between;gap:8px;padding:5px 0;font-size:12px;border-bottom:1px solid rgba(148,163,184,0.12);">
      <span style="color:${unlocked ? '#5EEAD4' : '#94A3B8'};font-weight:700;">R${ev.rank} · ${ev.label}</span>
      <span style="color:${unlocked ? '#E2E8F0' : '#8FA7B5'};text-align:right;">${ev.desc}</span>
    </div>`;
  }).join('');

  const frameMods = Object.values(FRAME_MODULES).filter((m) => m.frameId === frameId);
  const modCardsHtml = frameMods.map((m) => {
    const owned = Boolean(unlockedMods[m.id]);
    const equipped = eqModId === m.id;
    const canBuy = !owned && bank >= m.cost;
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(148,163,184,0.14);">
      <div style="min-width:0;">
        <div style="font-size:12px;font-weight:700;color:${equipped ? '#FDE68A' : '#F8FAFC'};">${m.label}</div>
        <div style="font-size:12px;color:#CBD5E1;">${m.desc}</div>
      </div>
      ${equipped
        ? '<span style="font-family:Orbitron,sans-serif;font-size:12px;color:#FDE68A;font-weight:800;">EQUIPPED</span>'
        : owned
          ? `<button class="ir-v8-bell-btn" data-equip-mod="${m.id}" type="button" style="padding:5px 9px;">EQUIP</button>`
          : `<button class="ir-v8-bell-btn" data-buy-mod="${m.id}" ${canBuy ? '' : 'disabled'} type="button" style="padding:5px 9px;">${m.cost} CR</button>`}
    </div>`;
  }).join('');

  const renderWeaponCard = (w, slot) => {
    const owned = w.unlockByDefault || unlockedWeaps.has(w.id);
    const craft = V12_WEAPON_CRAFT_COSTS[w.id];
    const isEq = eq[slot] === w.id;
    if (owned) {
      return `<button class="ir-v8-weap-card" data-slot="${slot}" data-wid="${w.id}" data-equipped="${isEq}" type="button">
        <span class="ir-v8-eq-badge">EQUIPPED</span>
        <div class="ir-v8-weap-ico">${buildWeaponIcon(w.id)}</div>
        <strong>${w.label}</strong>
        <small>${w.shortDesc}</small>
      </button>`;
    }
    const canCraft = craft && bank >= craft.cost;
    return `<div class="ir-v8-weap-card" style="opacity:0.92;">
      <div class="ir-v8-weap-ico" style="color:#94A3B8;">${buildWeaponIcon(w.id)}</div>
      <strong>${w.label}</strong>
      <small>Unlock in ${craft?.freeMission || 'Story'} or build now</small>
      ${craft ? `<button class="ir-v8-bell-btn" data-craft-weap="${w.id}" ${canCraft ? '' : 'disabled'} type="button" style="width:100%;margin-top:4px;padding:4px;">CRAFT ${craft.cost} CR</button>` : ''}
    </div>`;
  };

  return `<div class="ir-v8-hangar-pane">
    <div class="ir-v8-frame-row">
      ${['breaker', 'goliath', 'specter'].map((fid) => `<button class="ir-v8-pill" data-frame="${fid}" data-active="${frameId === fid}" type="button">${fid.toUpperCase()}</button>`).join('')}
    </div>
    <div class="ir-v8-role-card" style="margin-top:0;padding:7px 10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="ir-v8-j-sub" style="margin:0;">${roleTitle} · RANK ${mastery.rank}/5</span>
        <span style="font-family:Orbitron,sans-serif;font-size:12px;color:#FDE68A;font-weight:800;">PWR ${mods.powerRating} · ${bank} CR</span>
      </div>
      <div style="font-size:12px;color:#CBD5E1;margin:2px 0 4px;">${roleDesc}</div>
      <div class="ir-v8-stat-track"><div class="ir-v8-stat-fill" style="width:${Math.round(mastery.progress01 * 100)}%;background:#F59E0B;"></div></div>
      <div style="font-size:12px;color:#CBD5E1;margin-top:2px;">Mastery XP: ${mastery.xp}${mastery.nextRankXp ? ` / ${mastery.nextRankXp}` : ' (MAX)'} · Armor: ${Math.round(mods.armorMitigation * 100)}% DR</div>
    </div>
    ${buildSuitUpgradeCardHtml({
      suitPressureTier: suitTier,
      frameBonusM: (Number(MECH_FRAMES[frameId]?.hullDepthBonusM) || 0) + (v8.ratedDepthBonusM || 0) + mods.depthBonusM,
      salvageBank: bank,
      v16Ores,
      v8Campaign: v8,
    })}
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">CORE MECH UPGRADES (PLAY TO EARN CREDITS)</div>
      ${coreRowsHtml}
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">CHASSIS EVOLUTIONS (UNLOCKED BY PLAYING ${frameId.toUpperCase()})</div>
      ${evoHtml}
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">SIGNATURE MODULES</div>
      ${modCardsHtml}
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">PRIMARY ARM</div>
      <div class="ir-v8-weap-grid">${Object.values(V8_PRIMARY_WEAPONS).map((w) => renderWeaponCard(w, 'primary')).join('')}</div>
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">ORDNANCE POD</div>
      <div class="ir-v8-weap-grid">${Object.values(V8_ORDNANCE_WEAPONS).map((w) => renderWeaponCard(w, 'ordnance')).join('')}</div>
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">CHASSIS LIVERY</div>
      <div class="ir-v8-livery-row">
        ${Object.values(MECH_LIVERIES).slice(0, 6).map((lv) => `<button class="ir-v8-livery-btn" data-livery="${lv.id}" data-active="${(snap.selectedLiveryId || 'pelagic_standard') === lv.id}" type="button"><span class="ir-v8-liv-dot" style="background:linear-gradient(135deg,${lv.swatchHex || '#8FA7B5'} 50%,${lv.accentHex || '#22d3ee'} 50%);"></span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${lv.label.toUpperCase()}</span></button>`).join('')}
      </div>
    </div>
  </div>`;
}

export function bindV12HangarEvents(containerEl, handlers = {}) {
  if (!containerEl) return;
  for (const b of containerEl.querySelectorAll('[data-frame]')) {
    b.addEventListener('click', () => { handlers.onSelectFrame?.(b.dataset.frame); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-wid]')) {
    b.addEventListener('click', () => { handlers.onEquipWeapon?.(b.dataset.slot, b.dataset.wid); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-livery]')) {
    b.addEventListener('click', () => { handlers.onSelectLivery?.(b.dataset.livery); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-core-up]')) {
    b.addEventListener('click', () => { handlers.onUpgradeCoreSystem?.(b.dataset.coreUp); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-buy-mod]')) {
    b.addEventListener('click', () => { handlers.onPurchaseModule?.(b.dataset.buyMod); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-equip-mod]')) {
    b.addEventListener('click', () => { handlers.onEquipModule?.(b.dataset.equipMod); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-craft-weap]')) {
    b.addEventListener('click', () => { handlers.onCraftWeapon?.(b.dataset.craftWeap); handlers.rerender?.(); });
  }
  bindSuitUpgradeButton(containerEl, () => { handlers.onUpgradeSuit?.(); handlers.rerender?.(); });
}
