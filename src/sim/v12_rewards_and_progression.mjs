// Ironreef v12.0: Continuous Play Rewards System ("Rewards Just For Playing").
// Pilot Level 1-25 XP Track, 3-Min Active Playtime Supply Drops, 7-Day Daily Dive Streak,
// 3 Live-Tracked Rotating Bounties, and Defeat Telemetry Stipend.
// Pure deterministic simulation (Zero DOM / Three.js / Math.random).

import { clamp, hashStringSeed, mulberry32 } from './prng.mjs';
import { addFrameMasteryXp } from './v12_mech_advancements.mjs';

export const PLAYTIME_SUPPLY_DROP_SEC = 180; // 3 minutes of active diving fills a Drop Pod!
export const MAX_PILOT_LEVEL = 25;
export const MAX_BOUNTIES_PER_DAY = 12;

export const V12_PILOT_TITLES = Object.freeze([
  Object.freeze({ minLevel: 1, title: 'CADET DIVER' }),
  Object.freeze({ minLevel: 3, title: 'REEF SCOUT' }),
  Object.freeze({ minLevel: 5, title: 'SHELF BREAKER' }),
  Object.freeze({ minLevel: 8, title: 'KELP RANGER' }),
  Object.freeze({ minLevel: 11, title: 'WRECK SALVAGER' }),
  Object.freeze({ minLevel: 14, title: 'CANYON VANGUARD' }),
  Object.freeze({ minLevel: 17, title: 'HADAL WARDEN' }),
  Object.freeze({ minLevel: 20, title: 'TRENCH CAPTAIN' }),
  Object.freeze({ minLevel: 23, title: 'LEVIATHAN SLAYER' }),
  Object.freeze({ minLevel: 25, title: 'ABYSSAL SOVEREIGN' }),
]);

export function xpForPilotLevel(level) {
  const L = clamp(Math.floor(Number(level) || 1), 1, MAX_PILOT_LEVEL);
  if (L <= 1) return 0;
  return Math.round(180 * Math.pow(L - 1, 1.55));
}

export const V12_LEVEL_REWARDS = Object.freeze(
  Array.from({ length: MAX_PILOT_LEVEL }, (_, i) => {
    const level = i + 1;
    if (level === 1) return Object.freeze({ level: 1, salvage: 0, repairKits: 0, rerollTokens: 0, liveryId: null, label: 'CERTIFIED DIVER' });
    const salvage = 150 + level * 45;
    const repairKits = level % 3 === 0 ? 2 : 0;
    const rerollTokens = level % 4 === 0 ? 1 : 0;
    const liveryId = level === 5 ? 'hadal_hazard' : level === 10 ? 'coral_vanguard' : level === 15 ? 'trench_obsidian' : level === 20 ? 'pelagic_gold_ace' : null;
    const parts = [`+${salvage} CR`];
    if (repairKits) parts.push(`+${repairKits} REPAIR`);
    if (rerollTokens) parts.push(`+${rerollTokens} REROLL`);
    if (liveryId) parts.push('NEW LIVERY');
    return Object.freeze({ level, salvage, repairKits, rerollTokens, liveryId, label: parts.join(' · ') });
  })
);

export const V12_DAILY_STREAK_REWARDS = Object.freeze([
  Object.freeze({ day: 1, salvage: 220, repairKits: 1, rerollTokens: 0, xp: 120, label: 'DAY 1 · +220 CR · 1 REPAIR' }),
  Object.freeze({ day: 2, salvage: 280, repairKits: 0, rerollTokens: 1, xp: 150, label: 'DAY 2 · +280 CR · 1 REROLL' }),
  Object.freeze({ day: 3, salvage: 360, repairKits: 2, rerollTokens: 0, xp: 180, label: 'DAY 3 · +360 CR · 2 REPAIR' }),
  Object.freeze({ day: 4, salvage: 420, repairKits: 1, rerollTokens: 1, xp: 210, label: 'DAY 4 · +420 CR · +1/+1 KIT' }),
  Object.freeze({ day: 5, salvage: 520, repairKits: 2, rerollTokens: 1, xp: 250, label: 'DAY 5 · +520 CR · +2/+1 KIT' }),
  Object.freeze({ day: 6, salvage: 650, repairKits: 2, rerollTokens: 2, xp: 300, label: 'DAY 6 · +650 CR · SUPPLY CACHE' }),
  Object.freeze({ day: 7, salvage: 900, repairKits: 3, rerollTokens: 2, xp: 450, label: 'DAY 7 · +900 CR · APEX CACHE' }),
]);

export const V12_BOUNTY_CATALOG = Object.freeze([
  Object.freeze({ id: 'bt_swim_350', metric: 'distanceM', goal: 350, label: 'Explore 350m of ocean', rewardCr: 180, rewardXp: 140 }),
  Object.freeze({ id: 'bt_sonar_4', metric: 'sonar', goal: 4, label: 'Ping Sonar [Q] 4 times', rewardCr: 160, rewardXp: 120 }),
  Object.freeze({ id: 'bt_kill_6', metric: 'kills', goal: 6, label: 'Defeat 6 hostile machines', rewardCr: 240, rewardXp: 180 }),
  Object.freeze({ id: 'bt_parry_2', metric: 'parries', goal: 2, label: 'Land 2 Parries [X]', rewardCr: 260, rewardXp: 190 }),
  Object.freeze({ id: 'bt_breach_2', metric: 'breachRips', goal: 2, label: 'Use Harpoon Rip [RMB] twice', rewardCr: 260, rewardXp: 200 }),
  Object.freeze({ id: 'bt_poi_1', metric: 'pois', goal: 1, label: 'Discover 1 new landmark', rewardCr: 220, rewardXp: 170 }),
  Object.freeze({ id: 'bt_vault_1', metric: 'vaults', goal: 1, label: 'Open 1 Black-Box Vault', rewardCr: 250, rewardXp: 185 }),
  Object.freeze({ id: 'bt_mine_3', metric: 'mines', goal: 3, label: 'Clear 3 Sea-Mines', rewardCr: 210, rewardXp: 160 }),
  Object.freeze({ id: 'bt_salvage_400', metric: 'salvage', goal: 400, label: 'Gather 400 Salvage Credits', rewardCr: 220, rewardXp: 175 }),
  Object.freeze({ id: 'bt_quest_1', metric: 'sideQuests', goal: 1, label: 'Finish 1 Side Quest', rewardCr: 300, rewardXp: 240 }),
  Object.freeze({ id: 'bt_vent_3', metric: 'steamVents', goal: 3, label: 'Vent Weapon Heat [R] 3 times', rewardCr: 150, rewardXp: 110 }),
  Object.freeze({ id: 'bt_dive_150', metric: 'diveSec', goal: 150, label: 'Dive actively for 2.5 minutes', rewardCr: 200, rewardXp: 160 }),
]);

const ACTIVITY_XP = Object.freeze({
  diveSec: 1.5,
  distanceM: 0.18,
  sonar: 22,
  kills: 45,
  eliteKills: 95,
  bossKills: 280,
  parries: 38,
  breachRips: 48,
  vaults: 80,
  mines: 28,
  pois: 90,
  missions: 220,
  sideQuests: 160,
  steamVents: 12,
  hydroLaunch: 6,
  salvage: 0.08,
});

function pickRotatingBounties(existingIds = [], count = 3, seed = 2026) {
  const rng = mulberry32(hashStringSeed(String(seed)) >>> 0);
  const blocked = new Set(existingIds);
  const pool = V12_BOUNTY_CATALOG.filter((b) => !blocked.has(b.id));
  const src = pool.length >= count ? pool : [...V12_BOUNTY_CATALOG];
  const out = [];
  while (out.length < count && src.length > 0) {
    const idx = Math.floor(rng() * src.length);
    const spec = src.splice(idx, 1)[0];
    out.push({ id: spec.id, metric: spec.metric, label: spec.label, goal: spec.goal, rewardCr: spec.rewardCr, rewardXp: spec.rewardXp, progress: 0, completed: false, claimed: false });
  }
  return out;
}

export function createDefaultV12RewardsState(seed = 20261223) {
  return {
    pilotXp: 0,
    claimedLevelRewards: [1],
    activeDiveSec: 0,
    supplyDropsReady: 0,
    supplyDropsClaimed: 0,
    streakDay: 1,
    lastStreakClaimDate: null,
    bountyRotateCount: 0,
    activeBounties: pickRotatingBounties([], 3, seed),
    totalBountiesClaimed: 0,
    bountiesClaimedToday: 0,
    bountyDayKeyUtc: null,
    lifetimeActiveDiveSec: 0,
    lifetimeDistanceM: 0,
  };
}

export function normalizeV12RewardsState(raw) {
  const def = createDefaultV12RewardsState();
  if (!raw || typeof raw !== 'object') return def;
  const claimedLv = Array.isArray(raw.claimedLevelRewards)
    ? Array.from(new Set([1, ...raw.claimedLevelRewards.map((n) => Math.floor(Number(n))).filter((n) => n >= 1 && n <= MAX_PILOT_LEVEL)]))
    : [1];
  const bounties = Array.isArray(raw.activeBounties) && raw.activeBounties.length > 0
    ? raw.activeBounties.slice(0, 3).map((b) => {
        const spec = V12_BOUNTY_CATALOG.find((c) => c.id === b?.id) || V12_BOUNTY_CATALOG[0];
        const progress = Math.max(0, Math.min(spec.goal, Math.round(Number(b?.progress) || 0)));
        return { id: spec.id, metric: spec.metric, label: spec.label, goal: spec.goal, rewardCr: spec.rewardCr, rewardXp: spec.rewardXp, progress, completed: Boolean(b?.completed || progress >= spec.goal), claimed: Boolean(b?.claimed) };
      })
    : def.activeBounties;
  return {
    pilotXp: Math.max(0, Math.floor(Number(raw.pilotXp) || 0)),
    claimedLevelRewards: claimedLv,
    activeDiveSec: Math.max(0, Math.min(PLAYTIME_SUPPLY_DROP_SEC * 2, Number(raw.activeDiveSec) || 0)),
    supplyDropsReady: Math.max(0, Math.min(9, Math.floor(Number(raw.supplyDropsReady) || 0))),
    supplyDropsClaimed: Math.max(0, Math.floor(Number(raw.supplyDropsClaimed) || 0)),
    streakDay: clamp(Math.floor(Number(raw.streakDay) || 1), 1, 7),
    lastStreakClaimDate: typeof raw.lastStreakClaimDate === 'string' ? raw.lastStreakClaimDate.slice(0, 16) : null,
    bountyRotateCount: Math.max(0, Math.floor(Number(raw.bountyRotateCount) || 0)),
    activeBounties: bounties,
    totalBountiesClaimed: Math.max(0, Math.floor(Number(raw.totalBountiesClaimed) || 0)),
    bountiesClaimedToday: Math.max(0, Math.floor(Number(raw.bountiesClaimedToday) || 0)),
    bountyDayKeyUtc: typeof raw.bountyDayKeyUtc === 'string' ? raw.bountyDayKeyUtc.slice(0, 16) : null,
    lifetimeActiveDiveSec: Math.max(0, Number(raw.lifetimeActiveDiveSec) || 0),
    lifetimeDistanceM: Math.max(0, Number(raw.lifetimeDistanceM) || 0),
  };
}

export function computePilotLevelFromXp(xp = 0) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  for (let L = 2; L <= MAX_PILOT_LEVEL; L++) {
    if (safeXp >= xpForPilotLevel(L)) level = L;
    else break;
  }
  const curLevelXp = xpForPilotLevel(level);
  const nextLevelXp = level < MAX_PILOT_LEVEL ? xpForPilotLevel(level + 1) : null;
  const progress01 = nextLevelXp == null ? 1.0 : clamp((safeXp - curLevelXp) / Math.max(1, nextLevelXp - curLevelXp), 0, 1);
  let title = V12_PILOT_TITLES[0].title;
  for (let i = 0; i < V12_PILOT_TITLES.length; i++) {
    if (level >= V12_PILOT_TITLES[i].minLevel) title = V12_PILOT_TITLES[i].title;
  }
  return { level, title, xp: safeXp, curLevelXp, nextLevelXp, progress01 };
}

export function recordPlayActivity(rewardsState, profile, activityType, amount = 1, opts = {}) {
  const { frameId = 'breaker', rewardMult = 1.0, enforceAntiSpam = false, simTimeSec = 0, heatBeforeVent = 0, nearEnemy = false, movedSinceSonarM = 0 } = opts || {};
  const r = rewardsState;
  const emitted = [];
  if (!r || !activityType) return emitted;
  const amt = Math.max(0, Number(amount) || 0);
  if (amt <= 0) return emitted;
  if (enforceAntiSpam) {
    if (activityType === 'steamVents' && heatBeforeVent < 35) return emitted;
    if (activityType === 'sonar') {
      if (simTimeSec - (r._lastSonarCreditSec ?? -99) < 12 || (!nearEnemy && movedSinceSonarM < 20)) return emitted;
      r._lastSonarCreditSec = simTimeSec;
    }
  }

  const mult = Math.max(0.5, Math.min(3.0, Number(rewardMult) || 1.0));
  const beforeLv = computePilotLevelFromXp(r.pilotXp).level;
  const baseXp = (ACTIVITY_XP[activityType] || 0) * amt * mult;
  const gainedXp = baseXp > 0 ? Math.max(0, Math.round(baseXp)) : 0;

  if (gainedXp > 0) {
    r.pilotXp += gainedXp;
    const afterLv = computePilotLevelFromXp(r.pilotXp);
    if (afterLv.level > beforeLv) {
      for (let lv = beforeLv + 1; lv <= afterLv.level; lv++) {
        emitted.push({ kind: 'v12_level_up', level: lv, title: afterLv.title, reward: V12_LEVEL_REWARDS[lv - 1] });
      }
    }
    if (profile) {
      const mRes = addFrameMasteryXp(profile, frameId, Math.round(gainedXp * 0.85));
      if (mRes.leveledUp) {
        emitted.push({ kind: 'v12_frame_rank_up', frameId: mRes.frameId, rank: mRes.newRank, evolution: mRes.newEvolution });
      }
    }
  }

  if (activityType === 'diveSec') {
    r.lifetimeActiveDiveSec += amt;
    r.activeDiveSec += amt;
    while (r.activeDiveSec >= PLAYTIME_SUPPLY_DROP_SEC) {
      r.activeDiveSec -= PLAYTIME_SUPPLY_DROP_SEC;
      if (r.supplyDropsReady < 9) {
        r.supplyDropsReady += 1;
        emitted.push({ kind: 'v12_supply_drop_ready', count: r.supplyDropsReady });
      }
    }
  } else if (activityType === 'distanceM') {
    r.lifetimeDistanceM += amt;
  }

  const metricKey = activityType === 'eliteKills' || activityType === 'bossKills' ? 'kills' : activityType;
  if (Array.isArray(r.activeBounties)) {
    for (let i = 0; i < r.activeBounties.length; i++) {
      const b = r.activeBounties[i];
      if (!b || b.completed || b.metric !== metricKey) continue;
      b.progress = Math.min(b.goal, b.progress + amt);
      if (b.progress >= b.goal) {
        b.progress = b.goal;
        b.completed = true;
        emitted.push({ kind: 'v12_bounty_complete', bountyId: b.id, label: b.label, rewardCr: b.rewardCr, rewardXp: b.rewardXp });
      }
    }
  }
  return emitted;
}

function ensureSinkInv(profile) {
  if (!profile.sinkInventory || typeof profile.sinkInventory !== 'object') profile.sinkInventory = { repairKits: 0, relicInsurance: 0, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 };
  return profile.sinkInventory;
}

function grantClaimXp(r, profile, xp, frameId = 'breaker') {
  const amt = Math.max(0, Math.round(Number(xp) || 0));
  const evts = [];
  if (amt <= 0) return evts;
  const beforeLv = computePilotLevelFromXp(r.pilotXp).level;
  r.pilotXp += amt;
  const afterLv = computePilotLevelFromXp(r.pilotXp);
  for (let lv = beforeLv + 1; lv <= afterLv.level; lv++) evts.push({ kind: 'v12_level_up', level: lv, title: afterLv.title, reward: V12_LEVEL_REWARDS[lv - 1] });
  if (profile) {
    const mRes = addFrameMasteryXp(profile, frameId, Math.round(amt * 0.5));
    if (mRes.leveledUp) evts.push({ kind: 'v12_frame_rank_up', frameId: mRes.frameId, rank: mRes.newRank, evolution: mRes.newEvolution });
  }
  return evts;
}

export function claimSupplyDrop(profile, rewardsState, seed = 42, frameId = 'breaker') {
  if (!profile || !rewardsState || (rewardsState.supplyDropsReady || 0) <= 0) return { ok: false, reason: 'none' };
  rewardsState.supplyDropsReady -= 1;
  rewardsState.supplyDropsClaimed += 1;
  const rng = mulberry32((hashStringSeed(`drop_${rewardsState.supplyDropsClaimed}_${seed}`) >>> 0));
  const salvage = 180 + Math.round(rng() * 170), bonusRepair = rng() < 0.68 ? 1 : 0, bonusReroll = bonusRepair ? 0 : 1, xp = 95 + Math.round(rng() * 65);
  profile.salvageBank = Math.max(0, Number(profile.salvageBank) || 0) + salvage;
  const inv = ensureSinkInv(profile);
  if (bonusRepair) inv.repairKits = Math.min(6, (inv.repairKits || 0) + bonusRepair);
  if (bonusReroll) inv.rerollTokens = Math.min(9, (inv.rerollTokens || 0) + bonusReroll);
  const events = grantClaimXp(rewardsState, profile, xp, frameId);
  return { ok: true, salvage, repairKits: bonusRepair, rerollTokens: bonusReroll, xp, salvageBank: profile.salvageBank, events };
}

export function claimLevelReward(profile, rewardsState, level) {
  if (!profile || !rewardsState) return { ok: false, reason: 'invalid' };
  const lv = Math.floor(Number(level) || 0);
  const spec = V12_LEVEL_REWARDS[lv - 1];
  const curLv = computePilotLevelFromXp(rewardsState.pilotXp).level;
  if (!spec || lv < 2 || lv > curLv) return { ok: false, reason: 'locked' };
  if (rewardsState.claimedLevelRewards.includes(lv)) return { ok: false, reason: 'claimed' };
  rewardsState.claimedLevelRewards.push(lv);
  profile.salvageBank = Math.max(0, Number(profile.salvageBank) || 0) + spec.salvage;
  const inv = ensureSinkInv(profile);
  if (spec.repairKits) inv.repairKits = Math.min(6, (inv.repairKits || 0) + spec.repairKits);
  if (spec.rerollTokens) inv.rerollTokens = Math.min(9, (inv.rerollTokens || 0) + spec.rerollTokens);
  if (spec.liveryId) {
    profile.unlockedLiveries = Array.isArray(profile.unlockedLiveries) ? profile.unlockedLiveries : ['pelagic_standard'];
    if (!profile.unlockedLiveries.includes(spec.liveryId)) profile.unlockedLiveries.push(spec.liveryId);
  }
  return { ok: true, level: lv, reward: spec, salvageBank: profile.salvageBank };
}

export function claimBountyReward(profile, rewardsState, bountyId, seed = 2026, dateKeyUtc = 'untracked', frameId = 'breaker') {
  if (!profile || !rewardsState || !Array.isArray(rewardsState.activeBounties)) return { ok: false, reason: 'invalid' };
  const dayKey = String(dateKeyUtc || 'untracked');
  if (rewardsState.bountyDayKeyUtc !== dayKey) { rewardsState.bountyDayKeyUtc = dayKey; rewardsState.bountiesClaimedToday = 0; }
  if ((rewardsState.bountiesClaimedToday || 0) >= MAX_BOUNTIES_PER_DAY) return { ok: false, reason: 'daily_cap' };
  const idx = rewardsState.activeBounties.findIndex((b) => b.id === bountyId);
  if (idx < 0) return { ok: false, reason: 'missing' };
  const b = rewardsState.activeBounties[idx];
  if (!b.completed) return { ok: false, reason: 'incomplete' };
  profile.salvageBank = Math.max(0, Number(profile.salvageBank) || 0) + b.rewardCr;
  const events = grantClaimXp(rewardsState, profile, b.rewardXp, frameId);
  rewardsState.totalBountiesClaimed += 1; rewardsState.bountiesClaimedToday = (rewardsState.bountiesClaimedToday || 0) + 1; rewardsState.bountyRotateCount += 1;
  const replacement = pickRotatingBounties(rewardsState.activeBounties.map((x) => x.id), 1, `${seed}_${rewardsState.bountyRotateCount}`)[0];
  rewardsState.activeBounties[idx] = replacement;
  return { ok: true, claimed: b, nextBounty: replacement, salvageBank: profile.salvageBank, events };
}

export function isDailyStreakClaimable(rewardsState, dateKeyUtc = 'untracked') {
  const key = String(dateKeyUtc || 'untracked');
  return Boolean(rewardsState && rewardsState.lastStreakClaimDate !== key);
}

export function claimDailyStreakReward(profile, rewardsState, dateKeyUtc = 'untracked', frameId = 'breaker') {
  if (!profile || !rewardsState) return { ok: false, reason: 'invalid' };
  const key = String(dateKeyUtc || 'untracked');
  if (rewardsState.lastStreakClaimDate === key) return { ok: false, reason: 'already_claimed' };
  const day = clamp(Math.floor(Number(rewardsState.streakDay) || 1), 1, 7), spec = V12_DAILY_STREAK_REWARDS[day - 1];
  profile.salvageBank = Math.max(0, Number(profile.salvageBank) || 0) + spec.salvage;
  const inv = ensureSinkInv(profile);
  if (spec.repairKits) inv.repairKits = Math.min(6, (inv.repairKits || 0) + spec.repairKits);
  if (spec.rerollTokens) inv.rerollTokens = Math.min(9, (inv.rerollTokens || 0) + spec.rerollTokens);
  const events = grantClaimXp(rewardsState, profile, spec.xp, frameId);
  rewardsState.lastStreakClaimDate = key; rewardsState.streakDay = day >= 7 ? 1 : day + 1;
  return { ok: true, day, reward: spec, salvageBank: profile.salvageBank, events };
}

export function computeDefeatTelemetryBonus(carriedSalvage = 0, diveDurationSec = 0) {
  const retained = Math.round(Math.max(0, Number(carriedSalvage) || 0) * 0.35), timeStipend = Math.min(260, Math.round(Math.max(0, Number(diveDurationSec) || 0) * 1.1));
  return { retainedSalvage: retained, timeStipend, totalCr: retained + timeStipend };
}

export function countUnclaimedRewards(rewardsState, dateKeyUtc = 'untracked') {
  if (!rewardsState) return 0;
  const dayKey = String(dateKeyUtc || 'untracked');
  const atBountyCap = rewardsState.bountyDayKeyUtc === dayKey && (rewardsState.bountiesClaimedToday || 0) >= MAX_BOUNTIES_PER_DAY;
  let n = (rewardsState.supplyDropsReady || 0) + (isDailyStreakClaimable(rewardsState, dayKey) ? 1 : 0);
  const curLv = computePilotLevelFromXp(rewardsState.pilotXp).level, claimed = new Set(rewardsState.claimedLevelRewards || [1]);
  for (let lv = 2; lv <= curLv; lv++) if (!claimed.has(lv)) n += 1;
  if (!atBountyCap && Array.isArray(rewardsState.activeBounties)) {
    for (let i = 0; i < rewardsState.activeBounties.length; i++) if (rewardsState.activeBounties[i]?.completed && !rewardsState.activeBounties[i]?.claimed) n += 1;
  }
  return n;
}
