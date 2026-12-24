// Ironreef v13.0: Interactive 30-Node Mech Skill Tree, Orlov's Weapon Overforge Workbench,
// 24-Mod Relic Socket Bay, 5-Act 18-Chapter Saga Overview, 3 Faction Standing Bars & Apex Hunts.
// Zero emojis, >= 12px text, crisp industrial bathysphere glass aesthetics.

import {
  V13_LOOT_RARITIES, V13_RELIC_MOD_CATALOG, V13_SKILL_TREE_NODES,
  computeV13CareerLevel, getAvailableSkillPoints,
} from '../sim/v13_skill_tree_and_loot.mjs';
import {
  V13_ALL_CHAPTERS, V13_APEX_HUNTS, V13_FACTIONS, V13_STORY_DECISIONS, computeFactionRank,
} from '../sim/v13_sovereign_campaign.mjs';
import { V13_BESTIARY_ENTRIES } from '../sim/v13_dopamine_combo_engine.mjs';
import { V15_INFUSE_COSTS, V15_SYNTH_COST, evaluateV15MasteryMilestones } from '../sim/v15_crafting_and_loadouts.mjs';
import { buildV15SagaProgressSummary } from '../sim/v15_story_codex_and_epilogue.mjs';
import { V8_ORDNANCE_WEAPONS, V8_PRIMARY_WEAPONS } from '../sim/v8_weapon_ballistics.mjs';

const BRANCH_META = Object.freeze([
  Object.freeze({ id: 'vanguard', label: 'VANGUARD · OFFENSE', color: '#F59E0B' }),
  Object.freeze({ id: 'bastion', label: 'BASTION · ARMOR', color: '#22D3EE' }),
  Object.freeze({ id: 'phantom', label: 'PHANTOM · HUNTER', color: '#A78BFA' }),
]);

export function buildV13SkillsAndForgeHtml(snap = {}) {
  const sk = snap.v13Skills || {};
  const rew = snap.v12Rewards || {};
  const prof = snap.profile || {};
  const bank = Math.max(0, Math.round(Number(prof.salvageBank ?? snap.v8Campaign?.salvage ?? 0)));
  const alloy = Math.max(0, Math.floor(Number(sk.refinedAlloy) || 0));
  const career = computeV13CareerLevel(rew.pilotXp || 0);
  const pts = getAvailableSkillPoints(sk, rew.pilotXp || 0);
  const ranks = sk.skillRanks || {};
  const ownedMods = new Set(sk.ownedModIds || ['mod_cryo_barrel']);
  const eqMods = sk.equippedRelicMods || {};
  const overforge = sk.weaponOverforge || {};
  const unlockedWeaps = new Set(snap.v8Campaign?.unlockedWeaponIds || ['twin_autocannon', 'acoustic_torpedo']);

  const branchesHtml = BRANCH_META.map((br) => {
    const nodes = V13_SKILL_TREE_NODES.filter((n) => n.branch === br.id);
    const cards = nodes.map((n) => {
      const rk = Math.floor(Number(ranks[n.id]) || 0);
      const reqOk = !n.req || (Math.floor(Number(ranks[n.req]) || 0) >= 1);
      const isMax = rk >= n.maxRank;
      const canBuy = reqOk && !isMax && pts.available > 0;
      const isKeystone = n.tier === 4 || Boolean(n.effect.arcChainHits || n.effect.torpedoFanExtra || n.effect.parryNovaRadius || n.effect.phaseSlipCrit);
      const badge = isKeystone ? `<span style="display:inline-block;padding:0 5px;margin-bottom:2px;background:rgba(245,158,11,0.18);border:1px solid ${br.color};color:${br.color};font-family:Orbitron,sans-serif;font-size:12px;font-weight:800;">KEYSTONE</span>` : '';
      return `<div style="padding:5px 8px;background:${isKeystone ? 'rgba(18,20,42,0.94)' : 'rgba(5,12,24,0.88)'};border:1px solid ${isMax ? br.color : canBuy ? 'rgba(253,230,138,0.65)' : 'rgba(148,163,184,0.22)'};border-left:3px solid ${rk > 0 ? br.color : '#334155'};margin-bottom:4px;">
        ${badge}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <strong style="font-family:Orbitron,sans-serif;font-size:12px;color:${rk > 0 ? '#F8FAFC' : reqOk ? '#E2E8F0' : '#94A3B8'};">T${n.tier} · ${n.label}</strong>
          <span style="font-family:Orbitron,sans-serif;font-size:12px;color:${br.color};font-variant-numeric:tabular-nums;">${rk}/${n.maxRank}</span>
        </div>
        <div style="font-size:12px;color:${reqOk ? '#CBD5E1' : '#94A3B8'};margin:1px 0 3px;">${n.desc}</div>
        ${isMax
          ? `<span style="font-family:Orbitron,sans-serif;font-size:12px;color:${br.color};font-weight:700;">MASTERED</span>`
          : `<button class="ir-v8-bell-btn" data-skill-node="${n.id}" ${canBuy ? '' : 'disabled'} type="button" style="padding:2px 7px;">${reqOk ? (pts.available > 0 ? 'UNLOCK (1 PT)' : 'NEED SKILL PT') : 'REQUIRES PREV TIER'}</button>`}
      </div>`;
    }).join('');
    return `<div style="flex:1;min-width:190px;">
      <div style="font-family:Orbitron,sans-serif;font-size:12px;font-weight:800;color:${br.color};letter-spacing:0.08em;margin-bottom:8px;padding-bottom:4px;border-bottom:1px solid ${br.color};">${br.label}</div>
      ${cards}
    </div>`;
  }).join('');

  const allWeapons = [...Object.values(V8_PRIMARY_WEAPONS), ...Object.values(V8_ORDNANCE_WEAPONS)];
  const forgeHtml = allWeapons.map((w) => {
    const owned = w.unlockByDefault || unlockedWeaps.has(w.id);
    const tier = Math.min(5, Math.floor(Number(overforge[w.id]) || 0));
    const alloyCost = 8 + tier * 10;
    const crCost = 220 + tier * 260;
    const canForge = owned && tier < 5 && alloy >= alloyCost && bank >= crCost;
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(148,163,184,0.14);">
      <div>
        <strong style="font-family:Orbitron,sans-serif;font-size:12px;color:${owned ? '#F8FAFC' : '#94A3B8'};">${w.label} · MK ${tier + 1}</strong>
        <div style="font-size:12px;color:#67E8F9;">+${tier * 8}% DMG · +${tier * 6}% COOL/STAGGER</div>
      </div>
      ${!owned
        ? '<span style="font-size:12px;color:#94A3B8;">LOCKED</span>'
        : tier >= 5
          ? '<span style="font-family:Orbitron,sans-serif;font-size:12px;color:#FDE68A;font-weight:800;">MAX MK 6</span>'
          : `<button class="ir-v8-bell-btn" data-overforge="${w.id}" ${canForge ? '' : 'disabled'} type="button" style="padding:4px 8px;">${alloyCost} AL · ${crCost} CR</button>`}
    </div>`;
  }).join('');

  const v15 = snap.v15Crafting || { modInfusions: {}, presets: [] };
  const canSynth = alloy >= V15_SYNTH_COST.alloy && bank >= V15_SYNTH_COST.cr;
  const modsHtml = V13_RELIC_MOD_CATALOG.filter((m) => ownedMods.has(m.id)).map((m) => {
    const rar = V13_LOOT_RARITIES[m.rarity] || V13_LOOT_RARITIES.common;
    const equipped = eqMods[m.slot] === m.id;
    const infLv = Math.min(2, Math.floor(Number(v15.modInfusions?.[m.id]) || 0));
    const infSpec = V15_INFUSE_COSTS[infLv];
    const canInf = Boolean(infSpec && alloy >= infSpec.alloy && bank >= infSpec.cr);
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;background:rgba(4,10,20,0.88);border:1px solid ${equipped ? rar.colorHex : 'rgba(148,163,184,0.22)'};border-left:3px solid ${rar.colorHex};margin-bottom:5px;">
      <div style="min-width:0;flex:1;">
        <div style="font-family:Orbitron,sans-serif;font-size:12px;color:${rar.colorHex};">${rar.label} · ${m.label}${infLv > 0 ? ` +${infLv}` : ''}</div>
        <div style="font-size:12px;color:#E2E8F0;">${m.desc}${infLv > 0 ? ` (+${infLv * 25}% INFUSED)` : ''}</div>
      </div>
      <div style="display:flex;gap:4px;flex-shrink:0;">
        ${infSpec ? `<button class="ir-v8-bell-btn" data-infuse-relic="${m.id}" ${canInf ? '' : 'disabled'} type="button" style="padding:4px 7px;" title="${infSpec.alloy} AL · ${infSpec.cr} CR">+25%</button>` : '<span style="font-family:Orbitron,sans-serif;font-size:12px;color:#FDE047;align-self:center;">MAX</span>'}
        <button class="ir-v8-bell-btn" data-equip-relic="${m.id}" type="button" style="padding:4px 8px;">${equipped ? 'UNEQ' : 'EQUIP'}</button>
      </div>
    </div>`;
  }).join('') || '<div style="font-size:12px;color:#94A3B8;">Defeat hostiles or synthesize Relic Mods below!</div>';

  return `
    <div class="ir-v8-map-left" style="overflow-y:auto;">
      <div class="ir-v8-j-card ir-v8-j-active" style="padding:8px 11px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <div class="ir-v8-j-eyebrow">SOVEREIGN SKILL MATRIX · CAREER LV ${career.level}${career.paragon > 0 ? ` · PARAGON +${career.paragon}` : ''}</div>
            <div class="ir-v8-j-title">SKILL POINTS: ${pts.available} (SPENT ${pts.spent}/${pts.earned}) · ARC HARPOON · PARRY NOVA · PHASE-SLIP</div>
          </div>
          <button class="ir-v8-bell-btn" data-respec-skills="true" ${pts.spent > 0 ? '' : 'disabled'} type="button">FREE RESPEC</button>
        </div>
      </div>
      <div style="display:flex;gap:12px;align-items:flex-start;">${branchesHtml}</div>
    </div>
    <div class="ir-v8-map-right">
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">ORLOV OVERFORGE BENCH · ${alloy} ALLOY · ${bank} CR</div>
        ${forgeHtml}
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">ORLOV RELIC SYNTHESIZER · ${V15_SYNTH_COST.alloy} AL · ${V15_SYNTH_COST.cr} CR</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-bottom:8px;">
          <button class="ir-v8-bell-btn" data-synth-relic="weapon" ${canSynth ? '' : 'disabled'} type="button">FORGE WPN</button>
          <button class="ir-v8-bell-btn" data-synth-relic="chassis" ${canSynth ? '' : 'disabled'} type="button">FORGE HULL</button>
          <button class="ir-v8-bell-btn" data-synth-relic="optic" ${canSynth ? '' : 'disabled'} type="button">FORGE OPTIC</button>
        </div>
        <div class="ir-v8-j-sub">RELIC MOD SOCKETS · ${ownedMods.size}/${V13_RELIC_MOD_CATALOG.length} FOUND</div>
        <div style="font-size:12px;color:#CBD5E1;margin-bottom:6px;">WPN [${eqMods.weapon ? 'ON' : 'EMPTY'}] · HULL [${eqMods.chassis ? 'ON' : 'EMPTY'}] · OPTIC [${eqMods.optic ? 'ON' : 'EMPTY'}]</div>
        <div style="max-height:190px;overflow-y:auto;">${modsHtml}</div>
      </div>
    </div>`;
}

export function buildV13CampaignAndFactionsHtml(snap = {}) {
  const v8 = snap.v8Campaign || {};
  const v13 = snap.v13Campaign || {};
  const bestiary = snap.v13Combo?.bestiaryKills || {};
  const doneV8 = new Set(v8.completedMissionIds || []);
  const doneV13 = new Set(v13.completedExpansionIds || []);
  const totalDone = doneV8.size + doneV13.size;
  const doneHunts = new Set(v13.completedHuntIds || []);
  const trackedHunt = v13.trackedHuntId || null;

  const factionsHtml = Object.values(V13_FACTIONS).map((f) => {
    const rk = computeFactionRank(v13.factionRep?.[f.id] || 0);
    return `<div style="padding:3px 7px;background:rgba(4,10,20,0.88);border:1px solid rgba(148,163,184,0.22);border-left:3px solid ${f.colorHex};margin-bottom:3px;">
      <div style="display:flex;justify-content:space-between;font-family:Orbitron,sans-serif;font-size:12px;">
        <strong style="color:${f.colorHex};">${f.label} · RANK ${rk.rank}/5</strong>
        <span style="color:#E2E8F0;font-variant-numeric:tabular-nums;">${rk.rep}${rk.nextRep ? `/${rk.nextRep}` : ' MAX'} · ${f.rankPerks[Math.min(4, rk.rank - 1)]}</span>
      </div>
      <div class="ir-v8-stat-track" style="margin:2px 0 0;height:6px;"><div class="ir-v8-stat-fill" style="width:${Math.round(rk.progress01 * 100)}%;background:${f.colorHex};"></div></div>
    </div>`;
  }).join('');

  const huntsHtml = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;">${V13_APEX_HUNTS.map((h) => {
    const done = doneHunts.has(h.id);
    const tracked = trackedHunt === h.id;
    const shortTitle = h.title.replace(/^APEX HUNT:\s*/i, '');
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:5px;padding:3px 6px;background:rgba(4,10,20,0.72);border-left:2px solid ${done ? '#5EEAD4' : '#F43F5E'};">
      <div style="min-width:0;">
        <strong style="display:block;font-size:12px;color:${done ? '#5EEAD4' : '#FECDD3'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${shortTitle} (-${h.depthM}M)</strong>
        <div style="font-size:12px;color:#CBD5E1;white-space:nowrap;">+${h.rewardCr} CR · +${h.rewardAlloy} AL</div>
      </div>
      ${done
        ? '<span style="font-family:Orbitron,sans-serif;font-size:12px;color:#5EEAD4;font-weight:700;">SLAIN</span>'
        : `<button class="ir-v8-bell-btn" data-track-hunt="${h.id}" type="button" style="padding:2px 7px;flex-shrink:0;">${tracked ? 'STOP' : 'HUNT'}</button>`}
    </div>`;
  }).join('')}</div>`;

  const pendingDec = v13.pendingDecisionId ? V13_STORY_DECISIONS[v13.pendingDecisionId] : null;
  const decBannerHtml = pendingDec ? `<div class="ir-v8-j-card ir-v8-j-active">
    <div class="ir-v8-j-eyebrow">PENDING STORY DECISION · ${pendingDec.title}</div>
    <p class="ir-v8-j-sum">${pendingDec.prompt}</p>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
      ${pendingDec.options.map((o) => `<button class="ir-v8-bell-btn" data-resolve-dec="${pendingDec.id}:${o.id}" type="button" style="white-space:normal;text-align:left;padding:6px 8px;">${o.label}<br/><span style="color:#CBD5E1;font-family:Chakra Petch,sans-serif;">${o.sub}</span></button>`).join('')}
    </div>
  </div>` : '';

  const chaptersHtml = V13_ALL_CHAPTERS.slice(6).map((ch, idx) => {
    const done = doneV13.has(ch.id);
    const active = Boolean(v8.campaignCompleted && !v13.expansionCompleted && idx === (v13.activeExpansionIdx || 0));
    return `<div style="padding:6px 8px;border-left:3px solid ${done ? '#22D3EE' : active ? '#F59E0B' : '#334155'};background:rgba(4,10,20,0.72);margin-bottom:5px;">
      <div style="font-family:Orbitron,sans-serif;font-size:12px;color:${done ? '#5EEAD4' : active ? '#FDE68A' : '#94A3B8'};">${ch.act} · CH ${ch.chapterNum} (${ch.code}) · ${ch.title} · ${done ? 'COMPLETE' : active ? 'ACTIVE' : 'LOCKED'}</div>
      <div style="font-size:12px;color:#CBD5E1;margin-top:2px;">${ch.summary}</div>
    </div>`;
  }).join('');

  const bestiaryHtml = V13_BESTIARY_ENTRIES.map((b) => {
    const k = Math.floor(Number(bestiary[b.id]) || 0);
    return `<div style="padding:5px 0;border-bottom:1px solid rgba(148,163,184,0.12);font-size:12px;">
      <div style="display:flex;justify-content:space-between;"><strong style="color:#F8FAFC;">${b.name}</strong><span style="color:${k >= b.masteryGoal ? '#5EEAD4' : '#67E8F9'};">${k}/${b.masteryGoal}</span></div>
      <div style="color:#CBD5E1;">Weak Point: ${b.weakPoint} · ${b.tactic}</div>
    </div>`;
  }).join('');

  const saga = buildV15SagaProgressSummary(v8, v13);
  const mastery = evaluateV15MasteryMilestones(snap);
  const actsBarHtml = `<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin-bottom:5px;">${saga.acts.map((a) => `<div style="padding:2px 5px;background:rgba(4,10,20,0.88);border:1px solid ${a.done >= a.total ? '#22D3EE' : 'rgba(148,163,184,0.24)'};text-align:center;font-family:Orbitron,sans-serif;font-size:12px;color:${a.done >= a.total ? '#5EEAD4' : '#CBD5E1'};">${a.act} ${a.done}/${a.total}</div>`).join('')}</div>`;
  const masteryHtml = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 10px;">${mastery.items.map((ms) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:2px 6px;background:rgba(4,10,20,0.68);border-left:2px solid ${ms.unlocked ? '#5EEAD4' : 'rgba(148,163,184,0.28)'};font-size:12px;">
    <strong style="color:${ms.unlocked ? '#5EEAD4' : '#F8FAFC'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${ms.desc}">${ms.label}</strong>
    <span style="font-family:Orbitron,sans-serif;color:${ms.unlocked ? '#FDE047' : '#94A3B8'};white-space:nowrap;">${ms.rewardText}</span>
  </div>`).join('')}</div>`;

  return `${decBannerHtml}
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">SOVEREIGN SAGA · ${totalDone}/18 CHAPTERS · 3 FACTIONS${saga.ending ? ` · ${saga.ending.title}` : ''}</div>
      ${actsBarHtml}
      ${factionsHtml}
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">CAREER MASTERY MILESTONES · ${mastery.unlockedCount}/${mastery.totalCount} PERMANENT PERKS</div>
      ${masteryHtml}
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">APEX WORLD BOSS HUNTS · ${doneHunts.size}/${V13_APEX_HUNTS.length} SLAIN</div>
      ${huntsHtml}
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">ACTS IV &amp; V EXPANSION CAMPAIGN (CHAPTERS 7-18)</div>
      <div style="max-height:220px;overflow-y:auto;">${chaptersHtml}</div>
    </div>
    <div class="ir-v8-j-card">
      <div class="ir-v8-j-sub">ABYSSAL BESTIARY &amp; TACTICAL WEAK POINTS</div>
      <div style="max-height:180px;overflow-y:auto;">${bestiaryHtml}</div>
    </div>`;
}

export function bindV13DeckEvents(containerEl, handlers = {}) {
  if (!containerEl) return;
  for (const b of containerEl.querySelectorAll('[data-skill-node]')) {
    b.addEventListener('click', () => { handlers.onAllocateSkill?.(b.dataset.skillNode); handlers.rerender?.(); });
  }
  containerEl.querySelector('[data-respec-skills]')?.addEventListener('click', () => { handlers.onRespecSkills?.(); handlers.rerender?.(); });
  for (const b of containerEl.querySelectorAll('[data-overforge]')) {
    b.addEventListener('click', () => { handlers.onOverforgeWeapon?.(b.dataset.overforge); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-equip-relic]')) {
    b.addEventListener('click', () => { handlers.onEquipRelicMod?.(b.dataset.equipRelic); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-synth-relic]')) {
    b.addEventListener('click', () => { handlers.onSynthesizeRelic?.(b.dataset.synthRelic); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-infuse-relic]')) {
    b.addEventListener('click', () => { handlers.onInfuseRelic?.(b.dataset.infuseRelic); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-track-hunt]')) {
    b.addEventListener('click', () => { handlers.onTrackApexHunt?.(b.dataset.trackHunt); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-resolve-dec]')) {
    b.addEventListener('click', () => {
      const [did, oid] = String(b.dataset.resolveDec || '').split(':');
      if (did && oid) { handlers.onResolveDecision?.(did, oid); handlers.rerender?.(); }
    });
  }
}
