// Ironreef v12.0: Continuous Play Rewards Hub UI ("Rewards Just For Playing").
// Renders Pilot Level 1-25 Track, 3-Min Active Playtime Supply Drops, 7-Day Daily Dive Streak,
// 3 Live-Tracked Rotating Bounties, Commendations & Difficulty Selector. Zero Emojis, >= 12px.

import {
  MAX_BOUNTIES_PER_DAY,
  PLAYTIME_SUPPLY_DROP_SEC,
  V12_DAILY_STREAK_REWARDS,
  V12_LEVEL_REWARDS,
  computePilotLevelFromXp,
  isDailyStreakClaimable,
} from '../sim/v12_rewards_and_progression.mjs';
import { V12_DIFFICULTY_PRESETS } from '../sim/v12_wayfinding_and_quests.mjs';
import { IRONREEF_ACHIEVEMENTS } from '../sim/v5_synergies_and_progression.mjs';

export function buildV12RewardsHubHtml(snap = {}) {
  const rew = snap.v12Rewards || {};
  const prof = snap.profile || {};
  const bank = Math.max(0, Math.round(Number(prof.salvageBank ?? snap.v8Campaign?.salvage ?? 0)));
  const lvInfo = computePilotLevelFromXp(rew.pilotXp || 0);
  const claimedSet = new Set(rew.claimedLevelRewards || [1]);
  const dropPct = Math.min(100, Math.round(((rew.activeDiveSec || 0) / PLAYTIME_SUPPLY_DROP_SEC) * 100));
  const dropReady = Math.max(0, Math.floor(rew.supplyDropsReady || 0));
  const dateKey = new Date().toISOString().slice(0, 10);
  const dailyReady = isDailyStreakClaimable(rew, dateKey);
  const curDay = Math.max(1, Math.min(7, Math.floor(rew.streakDay || 1)));
  const curDiff = snap.difficulty || 'standard';

  const levelStripHtml = V12_LEVEL_REWARDS.slice(1, 25).map((r) => {
    const unlocked = lvInfo.level >= r.level;
    const claimed = claimedSet.has(r.level);
    return `<div style="min-width:128px;padding:8px;background:rgba(4,10,20,0.88);border:1px solid ${claimed ? '#334155' : unlocked ? '#F59E0B' : 'rgba(148,163,184,0.22)'};display:flex;flex-direction:column;gap:4px;flex-shrink:0;">
      <strong style="font-family:Orbitron,sans-serif;font-size:12px;color:${claimed ? '#5EEAD4' : unlocked ? '#FDE68A' : '#CBD5E1'};">LV ${r.level}</strong>
      <span style="font-size:12px;color:#E2E8F0;">${r.label}</span>
      ${claimed
        ? '<span style="font-size:12px;color:#5EEAD4;font-weight:700;">CLAIMED</span>'
        : unlocked
          ? `<button class="ir-v8-bell-btn" data-claim-level="${r.level}" type="button" style="padding:4px 6px;">CLAIM</button>`
          : '<span style="font-size:12px;color:#94A3B8;">LOCKED</span>'}
    </div>`;
  }).join('');

  const todayBounties = rew.bountyDayKeyUtc === dateKey ? Math.floor(rew.bountiesClaimedToday || 0) : 0;
  const atBountyCap = todayBounties >= MAX_BOUNTIES_PER_DAY;
  const bountyHtml = (rew.activeBounties || []).map((b) => {
    const pct = Math.min(100, Math.round((b.progress / Math.max(1, b.goal)) * 100));
    return `<div style="padding:8px 0;border-bottom:1px solid rgba(148,163,184,0.16);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <strong style="font-size:12.5px;color:${b.completed ? '#FDE68A' : '#F8FAFC'};">${b.label}</strong>
        ${b.completed
          ? `<button class="ir-v8-bell-btn" data-claim-bounty="${b.id}" ${atBountyCap ? 'disabled' : ''} type="button" style="padding:4px 10px;">${atBountyCap ? `DAILY LIMIT (${MAX_BOUNTIES_PER_DAY}/${MAX_BOUNTIES_PER_DAY})` : `CLAIM +${b.rewardCr} CR`}</button>`
          : `<span style="font-size:12px;color:#67E8F9;font-variant-numeric:tabular-nums;">${Math.floor(b.progress)}/${b.goal}</span>`}
      </div>
      <div class="ir-v8-stat-track" style="margin-top:5px;"><div class="ir-v8-stat-fill" style="width:${pct}%;background:${b.completed ? '#F59E0B' : '#22D3EE'};"></div></div>
      <div style="font-size:12px;color:#CBD5E1;margin-top:2px;">Reward: +${b.rewardCr} CR · +${b.rewardXp} Pilot XP</div>
    </div>`;
  }).join('');

  const streakHtml = V12_DAILY_STREAK_REWARDS.map((d) => {
    const isToday = d.day === curDay;
    const passed = d.day < curDay;
    return `<div style="padding:6px 4px;text-align:center;border:1px solid ${isToday && dailyReady ? '#F59E0B' : passed ? '#2DD4BF' : 'rgba(148,163,184,0.22)'};background:${isToday ? 'rgba(245,158,11,0.16)' : 'rgba(4,10,20,0.82)'};font-size:12px;">
      <div style="font-family:Orbitron,sans-serif;font-weight:700;color:${passed ? '#5EEAD4' : isToday ? '#FDE68A' : '#CBD5E1'};">D${d.day}</div>
      <div style="color:#E2E8F0;margin-top:2px;">+${d.salvage}</div>
    </div>`;
  }).join('');

  const diffHtml = Object.values(V12_DIFFICULTY_PRESETS).map((d) =>
    `<button class="ir-v8-pill" data-diff="${d.id}" data-active="${curDiff === d.id}" type="button" title="${d.desc}">${d.label}</button>`
  ).join('');
  const curDiffSpec = V12_DIFFICULTY_PRESETS[curDiff] || V12_DIFFICULTY_PRESETS.standard;

  const unlockedAch = new Set(prof.unlockedAchievements || []);
  const achDone = unlockedAch.size;
  const achHtml = IRONREEF_ACHIEVEMENTS.map((a) => {
    const done = unlockedAch.has(a.id);
    return `<div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;border-bottom:1px solid rgba(148,163,184,0.12);">
      <span style="color:${done ? '#5EEAD4' : '#CBD5E1'};font-weight:${done ? '700' : '500'};">${a.title}</span>
      <span style="color:${done ? '#5EEAD4' : '#94A3B8'};">${done ? 'EARNED' : a.desc}</span>
    </div>`;
  }).join('');

  return `
    <div class="ir-v8-map-left" style="overflow-y:auto;">
      <div class="ir-v8-j-card ir-v8-j-active">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div class="ir-v8-j-eyebrow">PILOT LEVEL ${lvInfo.level} / 25 · ${lvInfo.title}</div>
            <div class="ir-v8-j-title">Bank: ${bank} CR · Active Dive: ${Math.floor((rew.lifetimeActiveDiveSec || 0) / 60)}m ${Math.floor((rew.lifetimeActiveDiveSec || 0) % 60)}s</div>
          </div>
          <span style="font-family:Orbitron,sans-serif;font-size:12px;color:#67E8F9;font-variant-numeric:tabular-nums;">${lvInfo.xp}${lvInfo.nextLevelXp ? ` / ${lvInfo.nextLevelXp}` : ''} XP</span>
        </div>
        <div class="ir-v8-stat-track" style="margin:6px 0 10px;"><div class="ir-v8-stat-fill" style="width:${Math.round(lvInfo.progress01 * 100)}%;background:#F59E0B;"></div></div>
        <div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;">${levelStripHtml}</div>
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">ACTIVE BOUNTIES · ${todayBounties}/${MAX_BOUNTIES_PER_DAY} TODAY</div>
        ${bountyHtml}${atBountyCap ? '<div style="font-size:12px;color:#94A3B8;margin-top:6px;">Daily bounty cap reached — resets at 00:00 UTC.</div>' : ''}
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">COMMENDATIONS · ${achDone}/${IRONREEF_ACHIEVEMENTS.length} (SCROLL FOR ALL)</div>
        <div style="max-height:112px;overflow-y:auto;padding-right:4px;">${achHtml}</div>
      </div>
    </div>
    <div class="ir-v8-map-right">
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">FIELD RESUPPLY POD (${dropPct}%)</div>
        <div style="font-size:12px;color:#CBD5E1;margin-bottom:6px;">Pelagic surface cranes dispatch resupply pods every 3m on dive.</div>
        <div class="ir-v8-stat-track" style="margin-bottom:8px;"><div class="ir-v8-stat-fill" style="width:${dropReady > 0 ? 100 : dropPct}%;background:${dropReady > 0 ? '#F59E0B' : '#2DD4BF'};"></div></div>
        <button class="ir-v8-bell-btn" data-claim-drop="true" ${dropReady > 0 ? '' : 'disabled'} type="button" style="width:100%;">${dropReady > 0 ? `UNPACK RESUPPLY POD (${dropReady} READY)` : 'CHARGING IN DIVE...'}</button>
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">PELAGIC SUPPLY MANIFEST (7-CYCLE)</div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:8px;">${streakHtml}</div>
        <button class="ir-v8-bell-btn" data-claim-daily="true" ${dailyReady ? '' : 'disabled'} type="button" style="width:100%;">${dailyReady ? `CLAIM CYCLE ${curDay} REQUISITION` : 'REQUISITION LOGGED TODAY'}</button>
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">CAMPAIGN DIFFICULTY</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:6px;">${diffHtml}</div>
        <div style="font-size:12px;color:#CBD5E1;">${curDiffSpec.desc}</div>
      </div>
      <div class="ir-v8-j-card">
        <div class="ir-v8-j-sub">NEED A LIFT?</div>
        <button class="ir-v8-bell-btn" data-return-dock="true" type="button" style="width:100%;">RETURN TO DRY-DOCK HUB</button>
      </div>
    </div>`;
}

export function bindV12RewardsEvents(containerEl, handlers = {}) {
  if (!containerEl) return;
  containerEl.querySelector('[data-claim-drop]')?.addEventListener('click', () => { handlers.onClaimDrop?.(); handlers.rerender?.(); });
  containerEl.querySelector('[data-claim-daily]')?.addEventListener('click', () => { handlers.onClaimDaily?.(); handlers.rerender?.(); });
  containerEl.querySelector('[data-return-dock]')?.addEventListener('click', () => { handlers.onReturnDryDock?.(); });
  for (const b of containerEl.querySelectorAll('[data-claim-level]')) {
    b.addEventListener('click', () => { handlers.onClaimLevel?.(Number(b.dataset.claimLevel)); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-claim-bounty]')) {
    b.addEventListener('click', () => { handlers.onClaimBounty?.(b.dataset.claimBounty); handlers.rerender?.(); });
  }
  for (const b of containerEl.querySelectorAll('[data-diff]')) {
    b.addEventListener('click', () => { handlers.onSetDifficulty?.(b.dataset.diff); handlers.rerender?.(); });
  }
}
