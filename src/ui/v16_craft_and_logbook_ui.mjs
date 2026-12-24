// Ironreef v16.0: Craft & Gear Fabricator + 3-Pill Logbook + System Terminal Views (<= 350 LOC).
// Zero emojis, >= 12px text, tabular-nums, safe obsidian-cream tokens.

import { BLACK_BOX_CODEX } from '../sim/constants.mjs';
import { V8_ORDNANCE_WEAPONS, V8_PRIMARY_WEAPONS } from '../sim/v8_weapon_ballistics.mjs';
import { V8_STORY_MISSIONS } from '../sim/v8_open_world_campaign.mjs';
import { WORLD_TIERS, advanceWorldTier } from '../sim/v10_economy_and_endgame.mjs';
import { V12_CORE_SYSTEMS, V12_WEAPON_CRAFT_COSTS } from '../sim/v12_mech_advancements.mjs';
import { V12_SIDE_QUESTS, V12_DIFFICULTY_PRESETS } from '../sim/v12_wayfinding_and_quests.mjs';
import { MAX_BOUNTIES_PER_DAY, PLAYTIME_SUPPLY_DROP_SEC, V12_DAILY_STREAK_REWARDS, computePilotLevelFromXp, isDailyStreakClaimable } from '../sim/v12_rewards_and_progression.mjs';
import { V13_LOOT_RARITIES, V13_RELIC_MOD_CATALOG } from '../sim/v13_skill_tree_and_loot.mjs';
import { V13_ALL_CHARACTERS, V13_APEX_HUNTS, V13_FACTIONS, V13_STORY_DECISIONS, computeFactionRank } from '../sim/v13_sovereign_campaign.mjs';
import { V13_BESTIARY_ENTRIES } from '../sim/v13_dopamine_combo_engine.mjs';
import { V15_INFUSE_COSTS, V15_SYNTH_COST, evaluateV15MasteryMilestones } from '../sim/v15_crafting_and_loadouts.mjs';
import { buildV15SagaProgressSummary } from '../sim/v15_story_codex_and_epilogue.mjs';
import { V16_ORE_CATALOG } from '../sim/v16_caves_and_mining.mjs';
import { bindV8JournalAudioButtons, buildV8AudioLogsListHtml } from './v8_story_journal.mjs';
import { bindV12RewardsEvents } from './v12_rewards_hub_ui.mjs';
import { bindV13DeckEvents } from './v13_sovereign_deck_ui.mjs';
import { svgIcon } from './v16_svg_icons.mjs';

const ORE_CATALOG = Object.freeze([
  { id: 'coral_quartz', label: 'CORAL QUARTZ', color: '#F59E0B', sellCr: V16_ORE_CATALOG.coral_quartz.sellCr },
  { id: 'abyssal_cobalt', label: 'ABYSSAL COBALT', color: '#38BDF8', sellCr: V16_ORE_CATALOG.abyssal_cobalt.sellCr },
  { id: 'hadal_voidcrystal', label: 'VOID CRYSTAL', color: '#A78BFA', sellCr: V16_ORE_CATALOG.hadal_voidcrystal.sellCr },
  { id: 'scrap_titanium', label: 'SCRAP TITANIUM', color: '#8FA7B5', sellCr: V16_ORE_CATALOG.scrap_titanium.sellCr },
]);

const WPN_SVG = {
  twin_autocannon: 'cannon', thermal_plasma_lance: 'lightning', rail_flechette: 'vanguard',
  acoustic_torpedo: 'torpedo', depth_charge_mortar: 'repair', emp_shock_mine: 'sonar',
};

export function buildV16CraftHtml(snap = {}) {
  const v8 = snap.v8Campaign || {};
  const sk = snap.v13Skills || {};
  const v15 = snap.v15Crafting || { modInfusions: {} };
  const rew = snap.v12Rewards || {};
  const prof = snap.profile || {};
  const bank = Math.max(0, Math.round(Number(prof.salvageBank ?? v8.salvage ?? 0)));
  const alloy = Math.max(0, Math.floor(Number(sk.refinedAlloy) || 0));
  const ores = snap.v16Ores || snap.player?.ores || v8.ores || prof.ores || {};
  const kits = Math.max(0, Math.floor(Number(prof.sinkInventory?.repairKits ?? snap.player?.repairKits ?? 0)));
  const quartz = Math.floor(Number(ores.coral_quartz) || 0);
  const titan = Math.floor(Number(ores.scrap_titanium) || 0);
  const canCraftKit = quartz >= 2 && titan >= 1 && kits < 6;
  const eq = snap.equippedWeapons || { primary: 'twin_autocannon', ordnance: 'acoustic_torpedo' };
  const unlockedWeaps = new Set(v8.unlockedWeaponIds || ['twin_autocannon', 'acoustic_torpedo']);
  const ownedMods = new Set(sk.ownedModIds || ['mod_cryo_barrel']);
  const eqMods = sk.equippedRelicMods || {};
  const overforge = sk.weaponOverforge || {};

  const oreGrid = ORE_CATALOG.map((o) => {
    const qty = Math.max(0, Math.floor(Number(ores[o.id]) || 0));
    return `<div class="ir-v16-ore-card" style="border-left:3px solid ${o.color};">
      <div style="display:flex;align-items:center;gap:8px;"><span style="color:${o.color};">${svgIcon(o.id, 20)}</span><div><div style="font-family:'Orbitron',sans-serif;font-size:12px;color:#F2EFE9;">${o.label}</div><div style="font-size:12px;color:#8FA7B5;">QTY ${qty} · ${o.sellCr} CR</div></div></div>
      <button class="ir-v8-bell-btn" data-sell-ore="${o.id}" ${qty > 0 ? '' : 'disabled'} type="button" style="padding:4px 9px;">SELL</button>
    </div>`;
  }).join('');

  const allWeapons = [...Object.values(V8_PRIMARY_WEAPONS), ...Object.values(V8_ORDNANCE_WEAPONS)];
  const wpnCards = allWeapons.map((w) => {
    const slot = V8_PRIMARY_WEAPONS[w.id] ? 'primary' : 'ordnance';
    const owned = w.unlockByDefault || unlockedWeaps.has(w.id);
    const isEq = eq[slot] === w.id;
    const mk = Math.min(5, Math.floor(Number(overforge[w.id]) || 0));
    const craft = V12_WEAPON_CRAFT_COSTS[w.id];
    const aCost = 8 + mk * 10, cCost = 220 + mk * 260;
    const canForge = owned && mk < 5 && alloy >= aCost && bank >= cCost;
    return `<div class="ir-v8-weap-card" data-equipped="${isEq}" style="padding:10px;">
      <span class="ir-v8-eq-badge">EQUIPPED</span>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><span class="ir-v8-weap-ico">${svgIcon(WPN_SVG[w.id] || 'cannon', 20)}</span><span style="font-family:'Orbitron',sans-serif;font-size:12px;color:#67E8F9;">MK ${mk + 1}</span></div>
      <strong>${w.label}</strong><small>${slot.toUpperCase()} · +${mk * 8}% DMG</small>
      <div style="display:flex;gap:5px;margin-top:4px;">
        ${owned ? `<button class="ir-v8-bell-btn" data-slot="${slot}" data-wid="${w.id}" type="button" style="flex:1;padding:3px 6px;">${isEq ? 'ACTIVE' : 'EQUIP'}</button>` : `<button class="ir-v8-bell-btn" data-craft-weap="${w.id}" ${craft && bank >= craft.cost ? '' : 'disabled'} type="button" style="flex:1;padding:3px 6px;">CRAFT ${craft?.cost || 0}</button>`}
        ${owned && mk < 5 ? `<button class="ir-v8-bell-btn" data-overforge="${w.id}" ${canForge ? '' : 'disabled'} type="button" style="padding:3px 6px;">${aCost}AL</button>` : ''}
      </div>
    </div>`;
  }).join('');

  const canSynth = alloy >= V15_SYNTH_COST.alloy && bank >= V15_SYNTH_COST.cr;
  const modsHtml = V13_RELIC_MOD_CATALOG.filter((m) => ownedMods.has(m.id)).map((m) => {
    const rar = V13_LOOT_RARITIES[m.rarity] || V13_LOOT_RARITIES.common;
    const eqp = eqMods[m.slot] === m.id;
    const infLv = Math.min(2, Math.floor(Number(v15.modInfusions?.[m.id]) || 0));
    const inf = V15_INFUSE_COSTS[infLv];
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;background:rgba(10,16,21,0.92);border:1px solid ${eqp ? rar.colorHex : 'rgba(143,167,181,0.28)'};border-left:3px solid ${rar.colorHex};margin-bottom:5px;">
      <div style="min-width:0;flex:1;"><div style="font-family:'Orbitron',sans-serif;font-size:12px;color:${rar.colorHex};">${rar.label} · ${m.label}${infLv > 0 ? ` +${infLv}` : ''}</div><div style="font-size:12px;color:#E6F0F5;">${m.desc}</div></div>
      <div style="display:flex;gap:4px;">${inf ? `<button class="ir-v8-bell-btn" data-infuse-relic="${m.id}" ${alloy >= inf.alloy && bank >= inf.cr ? '' : 'disabled'} type="button" style="padding:3px 7px;">+25%</button>` : ''}<button class="ir-v8-bell-btn" data-equip-relic="${m.id}" type="button" style="padding:3px 8px;">${eqp ? 'UNEQ' : 'EQUIP'}</button></div>
    </div>`;
  }).join('');

  const dateKey = new Date().toISOString().slice(0, 10);
  const todayB = rew.bountyDayKeyUtc === dateKey ? Math.floor(rew.bountiesClaimedToday || 0) : 0;
  const bountyHtml = (rew.activeBounties || []).map((b) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid rgba(143,167,181,0.16);">
    <div style="min-width:0;flex:1;"><div style="font-size:12px;font-weight:700;color:#F2EFE9;">${b.label}</div><div style="font-size:12px;color:#67E8F9;">${Math.floor(b.progress)}/${b.goal}</div></div>
    <div style="display:flex;gap:4px;align-items:center;"><span class="ir-v16-badge">+${b.rewardCr} CR</span>${b.completed ? `<button class="ir-v8-bell-btn" data-claim-bounty="${b.id}" ${todayB >= MAX_BOUNTIES_PER_DAY ? 'disabled' : ''} type="button" style="padding:3px 8px;">CLAIM</button>` : ''}</div>
  </div>`).join('');

  const lv = computePilotLevelFromXp(rew.pilotXp || 0);
  const dropPct = Math.min(100, Math.round(((rew.activeDiveSec || 0) / PLAYTIME_SUPPLY_DROP_SEC) * 100));
  const dropReady = Math.max(0, Math.floor(rew.supplyDropsReady || 0));
  const dailyReady = isDailyStreakClaimable(rew, dateKey);

  return `<div class="ir-v8-map-left" style="overflow-y:auto;">
    <div class="ir-v8-j-card ir-v8-j-active"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;"><span class="ir-v8-j-eyebrow">FABRICATOR · ${bank} CR · ${alloy} ALLOY · LV ${lv.level}</span><div style="display:flex;gap:8px;align-items:center;">${svgIcon('repair_kit', 16)} <span style="font-family:'Orbitron',sans-serif;font-size:12px;color:#5EEAD4;">KITS ${kits}/6</span><button class="ir-v8-bell-btn" data-craft-kit="true" ${canCraftKit ? '' : 'disabled'} type="button">CRAFT KIT (2Q+1T)</button></div></div></div>
    <div class="ir-v8-j-card"><div class="ir-v8-j-sub">RARE ORE INVENTORY</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">${oreGrid}</div></div>
    <div class="ir-v8-j-card"><div class="ir-v8-j-sub">LOADOUT ARMS &amp; OVERFORGE</div><div class="ir-v8-weap-grid">${wpnCards}</div></div>
  </div>
  <div class="ir-v8-map-right">
    <div class="ir-v8-j-card"><div class="ir-v8-j-sub">RELIC SYNTHESIZER (${V15_SYNTH_COST.alloy} AL · ${V15_SYNTH_COST.cr} CR)</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-bottom:8px;"><button class="ir-v8-bell-btn" data-synth-relic="weapon" ${canSynth ? '' : 'disabled'} type="button">FORGE WPN</button><button class="ir-v8-bell-btn" data-synth-relic="chassis" ${canSynth ? '' : 'disabled'} type="button">FORGE HULL</button><button class="ir-v8-bell-btn" data-synth-relic="optic" ${canSynth ? '' : 'disabled'} type="button">FORGE OPTIC</button></div>
      <div style="max-height:150px;overflow-y:auto;">${modsHtml}</div>
    </div>
    <div class="ir-v8-j-card"><div class="ir-v8-j-sub">BOUNTIES &amp; CONTRACTS (${todayB}/${MAX_BOUNTIES_PER_DAY})</div>${bountyHtml}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px;">
        <button class="ir-v8-bell-btn" data-claim-drop="true" ${dropReady > 0 ? '' : 'disabled'} type="button">${dropReady > 0 ? `POD (${dropReady})` : `POD ${dropPct}%`}</button>
        <button class="ir-v8-bell-btn" data-claim-daily="true" ${dailyReady ? '' : 'disabled'} type="button">${dailyReady ? 'DAILY SUPPLY' : 'CLAIMED'}</button>
      </div>
    </div>
  </div>`;
}

export function buildV16LogbookHtml(snap = {}, { subTab = 'story', searchQuery = '', activeLogKey = null } = {}) {
  const v8 = snap.v8Campaign || {};
  const v13 = snap.v13Campaign || {};
  const activeM = V8_STORY_MISSIONS[Math.max(0, Math.min(V8_STORY_MISSIONS.length - 1, Number(v8.activeMissionIndex) || 0))];
  const doneV8 = new Set(v8.completedMissionIds || []);
  const pills = [['story', 'STORY'], ['side', 'SIDE GOALS & HUNTS'], ['codex', 'CODEX & CREATURES']].map(([id, lbl]) =>
    `<button class="ir-v8-pill" data-logsub="${id}" data-active="${subTab === id}" type="button">${lbl}</button>`).join('');
  let content = '';

  if (subTab === 'story') {
    const saga = buildV15SagaProgressSummary(v8, v13);
    const pendingDec = v13.pendingDecisionId ? V13_STORY_DECISIONS[v13.pendingDecisionId] : null;
    const decHtml = pendingDec ? `<div class="ir-v8-j-card ir-v8-j-active"><div class="ir-v8-j-eyebrow">DECISION · ${pendingDec.title}</div><p class="ir-v8-j-sum">${pendingDec.prompt}</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">${pendingDec.options.map((o) => `<button class="ir-v8-bell-btn" data-resolve-dec="${pendingDec.id}:${o.id}" type="button">${o.label}</button>`).join('')}</div></div>` : '';
    const stepsHtml = activeM.steps.map((st, idx) => `<div class="ir-v8-step" data-state="${doneV8.has(activeM.id) || idx < (v8.activeStepIndex || 0) ? 'done' : idx === (v8.activeStepIndex || 0) ? 'now' : 'todo'}"><span class="ir-v8-step-dot"></span><span>${st.label}</span></div>`).join('');
    const facHtml = Object.values(V13_FACTIONS).map((f) => {
      const rk = computeFactionRank(v13.factionRep?.[f.id] || 0);
      return `<div style="padding:5px 8px;border-left:3px solid ${f.colorHex};background:rgba(10,16,21,0.88);"><div style="display:flex;justify-content:space-between;font-size:12px;"><strong style="color:${f.colorHex};">${f.label} · RK ${rk.rank}/5</strong><span>${rk.rep}${rk.nextRep ? `/${rk.nextRep}` : ' MAX'}</span></div></div>`;
    }).join('');
    const actsHtml = saga.acts.map((a) => `<div style="padding:4px 6px;border:1px solid ${a.done >= a.total ? '#22D3EE' : 'rgba(143,167,181,0.28)'};text-align:center;font-family:'Orbitron',sans-serif;font-size:12px;color:${a.done >= a.total ? '#5EEAD4' : '#E6F0F5'};">${a.act} ${a.done}/${a.total}</div>`).join('');
    content = `${decHtml}<div class="ir-v8-j-card ir-v8-j-active"><div class="ir-v8-j-eyebrow">${activeM.act} · ${activeM.code} · ACTIVE CHAPTER</div><div class="ir-v8-j-title">${activeM.title}</div><p class="ir-v8-j-sum">${activeM.summary}</p><div class="ir-v8-steps">${stepsHtml}</div></div>
      <div class="ir-v8-j-card"><div class="ir-v8-j-sub">SAGA (${saga.completedCount}/18) &amp; FACTIONS</div><div style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-bottom:8px;">${actsHtml}</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">${facHtml}</div></div>`;
  } else if (subTab === 'side') {
    const qs = snap.v12Quests || {}, doneQ = new Set(qs.completedQuestIds || []), doneH = new Set(v13.completedHuntIds || []);
    const sqHtml = V12_SIDE_QUESTS.map((q) => {
      const done = doneQ.has(q.id), tr = qs.trackedQuestId === q.id;
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(143,167,181,0.16);">
        <div style="min-width:0;flex:1;"><div style="display:flex;align-items:center;gap:6px;"><span class="ir-v16-opt-tag">OPTIONAL</span><strong style="font-size:12px;color:${done ? '#5EEAD4' : '#F2EFE9'};">${q.title}</strong></div><div style="font-size:12px;color:#8FA7B5;">${q.plainAction}</div></div>
        <div style="display:flex;gap:5px;align-items:center;"><span class="ir-v16-badge">+${q.rewardCr} CR</span>${q.rewardRepairKits ? '<span class="ir-v16-badge">KIT</span>' : ''}${done ? '<span style="font-size:12px;color:#5EEAD4;">DONE</span>' : `<button class="ir-v8-bell-btn" data-track-quest="${q.id}" type="button">${tr ? 'UNTRACK' : 'TRACK'}</button>`}</div>
      </div>`;
    }).join('');
    const hHtml = V13_APEX_HUNTS.map((h) => {
      const done = doneH.has(h.id), tr = v13.trackedHuntId === h.id;
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;background:rgba(10,16,21,0.88);border-left:3px solid ${done ? '#5EEAD4' : '#F43F5E'};">
        <div><span class="ir-v16-opt-tag">OPTIONAL</span> <strong style="font-size:12px;color:#F2EFE9;">${h.title.replace(/^APEX HUNT:\s*/i, '')} (-${h.depthM}M)</strong><div style="font-size:12px;color:#FDE68A;">+${h.rewardCr} CR · +${h.rewardAlloy} ALLOY</div></div>
        ${done ? '<span style="font-size:12px;color:#5EEAD4;">SLAIN</span>' : `<button class="ir-v8-bell-btn" data-track-hunt="${h.id}" type="button">${tr ? 'STOP' : 'HUNT'}</button>`}
      </div>`;
    }).join('');
    const ms = evaluateV15MasteryMilestones(snap);
    content = `<div class="ir-v8-j-card"><div class="ir-v8-j-sub">SIDE OBJECTIVES · ${doneQ.size}/${V12_SIDE_QUESTS.length}</div>${sqHtml}</div>
      <div class="ir-v8-j-card"><div class="ir-v8-j-sub">APEX WORLD HUNTS · ${doneH.size}/${V13_APEX_HUNTS.length} · MILESTONES ${ms.unlockedCount}/${ms.totalCount}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">${hHtml}</div></div>`;
  } else {
    const logs = buildV8AudioLogsListHtml({ v8Campaign: v8, searchQuery, activeLogKey });
    const codexSet = new Set(v8.codexUnlocked || []), bestiary = snap.v13Combo?.bestiaryKills || {};
    const chars = Object.values(V13_ALL_CHARACTERS).map((c) => `<div class="ir-v8-dossier"><img src="${c.portraitPath}" alt="${c.name}" class="ir-v8-dossier-img"/><div class="ir-v8-dossier-name" style="color:${c.accentHex};">${c.name.replace(/^HANDLER |^CAPTAIN |^DR\. |^CHIEF |^DIRECTOR |^SIGNAL GHOST /, '')}</div></div>`).join('');
    const codex = Object.entries(BLACK_BOX_CODEX).map(([cid, e]) => `<div style="padding:4px 7px;border-left:2px solid ${codexSet.has(cid) ? '#22D3EE' : '#8FA7B5'};margin-bottom:4px;font-size:12px;"><strong style="color:${codexSet.has(cid) ? '#67E8F9' : '#8FA7B5'};">${codexSet.has(cid) ? e.title : 'ENCRYPTED BLACK-BOX'}</strong></div>`).join('');
    const beasts = V13_BESTIARY_ENTRIES.map((b) => `<div style="padding:4px 0;border-bottom:1px solid rgba(143,167,181,0.16);font-size:12px;"><div style="display:flex;justify-content:space-between;"><strong style="color:#F2EFE9;">${b.name}</strong><span style="color:#67E8F9;">${Math.floor(Number(bestiary[b.id]) || 0)}/${b.masteryGoal}</span></div><div style="color:#8FA7B5;">Weak: ${b.weakPoint}</div></div>`).join('');
    content = `<div style="display:grid;grid-template-columns:1.2fr 1fr;gap:12px;min-height:0;flex:1;">
      <div class="ir-v8-j-card" style="display:flex;flex-direction:column;min-height:0;"><div class="ir-v8-j-sub">AUDIO TRANSMISSIONS (${logs.unlockedCount}/${logs.totalCount})</div><input type="search" data-journal-search="true" value="${searchQuery}" placeholder="Filter transcripts..." style="margin-bottom:8px;padding:6px 8px;background:#0A1015;border:1px solid rgba(34,211,238,0.34);color:#F2EFE9;font-size:12px;"/><div class="ir-v8-logs-list" style="max-height:none;flex:1;">${logs.html}</div></div>
      <div style="display:flex;flex-direction:column;gap:10px;overflow-y:auto;"><div class="ir-v8-j-card"><div class="ir-v8-j-sub">CAST DOSSIERS</div><div class="ir-v8-dossier-row">${chars}</div></div><div class="ir-v8-j-card"><div class="ir-v8-j-sub">BESTIARY</div>${beasts}</div><div class="ir-v8-j-card"><div class="ir-v8-j-sub">BLACK-BOX CODEX</div><div style="max-height:130px;overflow-y:auto;">${codex}</div></div></div>
    </div>`;
  }

  return `<div style="display:flex;flex-direction:column;gap:10px;width:100%;min-height:0;"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;flex-shrink:0;">${pills}</div><div style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;">${content}</div></div>`;
}

export function buildV16SystemHtml(snap = {}) {
  const v8 = snap.v8Campaign || {}, v14 = snap.v14Events || {}, curDiff = snap.difficulty || 'standard';
  const curTier = Math.max(1, Number(snap.worldTier || v8.worldTier || 1));
  const ops = [['op_1_sunlit_shelf', 'OP 01 · REEF RECLAMATION'], ['op_2_dreadnought_purge', 'OP 02 · GRAVEYARD PURGE'], ['op_3_charybdis_abyss', 'OP 03 · PROJECT CHARYBDIS'], ['op_4_apex_boss_raid', 'OP 04 · 4P APEX RAID'], ['endless_abyss', 'ENDLESS ABYSS']];
  const diffs = Object.values(V12_DIFFICULTY_PRESETS).map((d) => `<button class="ir-v8-pill" data-diff="${d.id}" data-active="${curDiff === d.id}" type="button">${d.label}</button>`).join('');
  const wts = WORLD_TIERS.map((wt) => `<button class="ir-v8-pill" data-wt="${wt.tier}" data-active="${curTier === wt.tier}" ${(wt.unlockRequiresCampaign && !v8.campaignCompleted) ? 'disabled' : ''} type="button">${wt.label}</button>`).join('');
  return `<div class="ir-v8-map-left" style="overflow-y:auto;">
    <div class="ir-v8-j-card ir-v8-j-active"><div class="ir-v8-j-sub">TERMINALS &amp; SQUAD LINK</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;"><button class="ir-v8-bell-btn" data-sys-act="options" type="button">SETTINGS / A11Y</button><button class="ir-v8-bell-btn" data-sys-act="online" type="button">CO-OP &amp; 2V2</button><button class="ir-v8-bell-btn" data-sys-act="drydock" type="button">RETURN DRY-DOCK</button></div>
    </div>
    <div class="ir-v8-j-card"><div class="ir-v8-j-sub">ENDLESS RIFT (BEST FLOOR ${v14.bestRiftFloor || 0}) &amp; OPERATIONS</div>
      <div style="display:flex;gap:8px;margin-bottom:8px;"><button class="ir-v8-bell-btn" data-v14-rift="${v14.riftActive ? 'stop' : 'start'}" type="button" style="flex:1;">${v14.riftActive ? 'EXIT RIFT' : 'ENTER ENDLESS RIFT'}</button><button class="ir-v8-bell-btn" data-v14-evt="true" ${v14.activeEvent ? 'disabled' : ''} type="button" style="flex:1;">${v14.activeEvent ? 'EVENT ACTIVE' : 'SCAN WORLD EVENT'}</button><button class="ir-v8-bell-btn" data-start-training="true" type="button" style="flex:1;">PROLOGUE TRAINING</button></div>
      ${ops.map(([id, title]) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid rgba(143,167,181,0.16);"><strong style="font-size:12px;color:#F2EFE9;">${title}</strong><button class="ir-v8-bell-btn" data-op-id="${id}" type="button">DEPLOY</button></div>`).join('')}
    </div>
  </div>
  <div class="ir-v8-map-right"><div class="ir-v8-j-card"><div class="ir-v8-j-sub">CAMPAIGN DIFFICULTY</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">${diffs}</div></div>
    <div class="ir-v8-j-card"><div class="ir-v8-j-sub">WORLD TIER ASCENSION</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">${wts}</div><button class="ir-v8-bell-btn" data-wt-ascend="true" ${v8.campaignCompleted && curTier < WORLD_TIERS.length ? '' : 'disabled'} type="button" style="width:100%;margin-top:8px;">ASCEND TIER</button></div>
  </div>`;
}

export function bindV16CraftEvents(el, handlers = {}) {
  if (!el) return;
  bindV13DeckEvents(el, handlers);
  bindV12RewardsEvents(el, handlers);
  for (const b of el.querySelectorAll('[data-wid]')) b.addEventListener('click', () => { handlers.onEquipWeapon?.(b.dataset.slot, b.dataset.wid); handlers.rerender?.(); });
  for (const b of el.querySelectorAll('[data-craft-weap]')) b.addEventListener('click', () => { handlers.onCraftWeapon?.(b.dataset.craftWeap); handlers.rerender?.(); });
  for (const b of el.querySelectorAll('[data-sell-ore]')) b.addEventListener('click', () => { handlers.onSellOre?.(b.dataset.sellOre); handlers.rerender?.(); });
  el.querySelector('[data-craft-kit]')?.addEventListener('click', () => { handlers.onCraftRepairKit?.(); handlers.rerender?.(); });
}

export function bindV16LogbookEvents(el, handlers = {}) {
  if (!el) return;
  for (const b of el.querySelectorAll('[data-logsub]')) b.addEventListener('click', () => handlers.onChangeLogSub?.(b.dataset.logsub));
  for (const b of el.querySelectorAll('[data-track-quest]')) b.addEventListener('click', () => { handlers.onTrackQuest?.(b.dataset.trackQuest); handlers.rerender?.(); });
  bindV13DeckEvents(el, handlers);
  bindV8JournalAudioButtons(el, handlers.onPlayAudioLog, handlers.onSearchChange);
}

export function bindV16SystemEvents(el, handlers = {}) {
  if (!el) return;
  bindV12RewardsEvents(el, handlers);
  for (const b of el.querySelectorAll('[data-sys-act]')) b.addEventListener('click', () => handlers.onSysAction?.(b.dataset.sysAct));
  for (const b of el.querySelectorAll('[data-op-id]')) b.addEventListener('click', () => handlers.onStartOperation?.(b.dataset.opId));
  el.querySelector('[data-start-training]')?.addEventListener('click', () => handlers.onStartTraining?.());
  el.querySelector('[data-v14-rift]')?.addEventListener('click', (ev) => (ev.currentTarget.dataset.v14Rift === 'stop' ? handlers.onStopEndlessRift?.() : handlers.onStartEndlessRift?.()));
  el.querySelector('[data-v14-evt]')?.addEventListener('click', () => handlers.onTriggerWorldEvent?.());
  for (const b of el.querySelectorAll('[data-wt]')) b.addEventListener('click', () => { handlers.onSetWorldTier?.(Number(b.dataset.wt)); handlers.rerender?.(); });
  el.querySelector('[data-wt-ascend]')?.addEventListener('click', () => { handlers.onAscendWorldTier?.(); handlers.rerender?.(); });
}
