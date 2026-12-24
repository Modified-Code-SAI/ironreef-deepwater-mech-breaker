// Ironreef v12.0: Unified Runtime Controller connecting Wayfinding HUD, Mini-Radar,
// First-Dive Coach, Underwater Immersion 3D Rig, Hydro-Visor, Immersion Audio,
// Continuous Play Rewards, Mech Suit Upgrades, and Side Quests.

import { sampleOceanWorld } from '../sim/world_gen.mjs';
import {
  V12_CORE_SYSTEM_ORDER, computeCoreSystemCost, craftWeaponBlueprint, equipFrameModule,
  normalizeCoreUpgrades, normalizeFrameMasteryXp, purchaseCoreSystemUpgrade, purchaseFrameModule,
} from '../sim/v12_mech_advancements.mjs';
import {
  claimBountyReward, claimDailyStreakReward, claimLevelReward, claimSupplyDrop, computePilotLevelFromXp,
  countUnclaimedRewards, createDefaultV12RewardsState, normalizeV12RewardsState, recordPlayActivity,
} from '../sim/v12_rewards_and_progression.mjs';
import { applyDifficultyToMatchState, getDifficultySpec, resolveUnifiedWaypoint } from '../sim/v12_wayfinding_and_quests.mjs';
import { getNextSuitPressureSpec } from '../sim/v11_abyss_and_suit.mjs';
import { checkV16SuitUpgradeGate } from '../sim/v16_explorer_economy.mjs';
import { createV12WayfindingHud } from '../ui/v12_wayfinding_hud.mjs';
import { createV12UnderwaterVisorFx } from '../ui/v12_underwater_visor_fx.mjs';
import { createV12UnderwaterImmersion } from '../rendering/v12_underwater_immersion.mjs';
import { createV12HydroImmersionAudio } from '../audio/v12_hydro_immersion_audio.mjs';
import { readAtomicEnvelope, writeAtomicEnvelope } from '../sim/v10_save_manager.mjs';
import { createV13RuntimeController } from './v13_runtime_controller.mjs';

const V12_REWARDS_KEY = 'ironreef_v12_rewards_v1';

function loadV12Rewards() {
  try {
    if (typeof localStorage === 'undefined') return createDefaultV12RewardsState();
    const env = readAtomicEnvelope(localStorage, V12_REWARDS_KEY);
    if (env.data) return normalizeV12RewardsState(env.data);
    return createDefaultV12RewardsState();
  } catch (_) {
    return createDefaultV12RewardsState();
  }
}

function saveV12Rewards(rew) {
  try {
    if (typeof localStorage === 'undefined' || !rew) return;
    writeAtomicEnvelope(localStorage, V12_REWARDS_KEY, normalizeV12RewardsState(rew));
  } catch (_) {}
}

export function createV12RuntimeController({
  scene, floatingOrigin, cameraCtrl = null, audioStudio = null, assetLoader = null,
  getMatchState = () => null, getLocalPlayer = () => null, getProfileSnapshot = () => null,
  onPersistProfile = () => {}, onSaveV8Campaign = () => {}, onShowUpgradeEffect = () => {}, openDeckTab = () => {},
} = {}) {
  const rewards = loadV12Rewards();
  const safezoneEl = typeof document !== 'undefined' ? (document.getElementById('hud-safezone') || document.body) : null;
  const overlayEl = typeof document !== 'undefined' ? document.body : null;

  const wayfindingHud = createV12WayfindingHud({
    mountEl: safezoneEl,
    onCoachDone: () => {
      try { localStorage.setItem('ironreef_v12_coach_done', '1'); } catch (_) {}
    },
  });
  const visorFx = createV12UnderwaterVisorFx({ mountEl: overlayEl });
  const immersion3D = createV12UnderwaterImmersion(scene);
  const v13Ctrl = createV13RuntimeController({
    scene, floatingOrigin, cameraCtrl, audioStudio, assetLoader, wayfindingHud, getMatchState, getLocalPlayer, getProfileSnapshot,
    getRewards: () => rewards, onPersistProfile, onSaveV8Campaign, onShowUpgradeEffect,
    triggerTrail: (sec) => immersion3D.triggerBreadcrumbTrail(sec),
  });
  let hydroAudio = null;
  let audioInit = false;
  const utcDay = () => new Date().toISOString().slice(0, 10);
  let lastWaypointId = null;
  let activeDiveAccum = 0, distAccum = 0, hasLastPos = false, lastSonarX = 0, lastSonarZ = 0, hasLastSonar = false, prevWeaponHeat = 0, lastSaveSec = 0, coachStartedForSession = false, masteryDirty = false, rewardsDirty = false;
  const lastPlayerPos = [0, 0, 0];
  const masteryBox = { frameMasteryXp: normalizeFrameMasteryXp(getProfileSnapshot()?.frameMasteryXp) };
  const flushMastery = (force = false) => {
    if (!force && !masteryDirty) return;
    onPersistProfile({ frameMasteryXp: { ...masteryBox.frameMasteryXp } });
    const st = getMatchState(); if (st) st.frameMasteryXp = { ...masteryBox.frameMasteryXp };
    masteryDirty = false;
  };

  function ensureAudio() {
    audioStudio?.unlock?.();
    if (audioInit || !audioStudio?.ctx) return;
    audioInit = true;
    const wetDest = audioStudio.submix?.wetExterior || audioStudio._wetLowpass || audioStudio.ctx.destination;
    const dryDest = audioStudio.submix?.dryCockpit || audioStudio.ctx.destination;
    hydroAudio = createV12HydroImmersionAudio(audioStudio.ctx, wetDest, dryDest);
  }

  function handleRewardEvents(evts) {
    if (!Array.isArray(evts) || evts.length === 0) return;
    for (let i = 0; i < evts.length; i++) {
      const e = evts[i];
      if (e.kind === 'v12_level_up') {
        hydroAudio?.playLevelUp?.();
        wayfindingHud.pushToast({ eyebrow: 'LEVEL UP', title: `PILOT LEVEL ${e.level}`, sub: `${e.title} · Claim in Rewards [K]`, tone: 'amber', durationSec: 4.0 });
      } else if (e.kind === 'v12_frame_rank_up') {
        flushMastery(true);
        hydroAudio?.playUpgradeChime?.();
        wayfindingHud.pushToast({ eyebrow: 'MECH RANK UP', title: `${String(e.frameId).toUpperCase()} RANK ${e.rank}`, sub: e.evolution ? `Unlocked: ${e.evolution.label}` : 'Stats upgraded!', tone: 'cyan', durationSec: 3.8 });
      } else if (e.kind === 'v12_supply_drop_ready') {
        hydroAudio?.playRewardChime?.();
        wayfindingHud.pushToast({ eyebrow: 'SUPPLY DROP READY', title: 'PELAGIC DROP POD', sub: 'Open in Rewards [K] for free loot!', tone: 'teal', durationSec: 4.2 });
      } else if (e.kind === 'v12_bounty_complete') {
        hydroAudio?.playRewardChime?.();
        wayfindingHud.pushToast({ eyebrow: 'BOUNTY COMPLETE', title: e.label, sub: `Claim +${e.rewardCr} CR in Rewards [K]`, tone: 'teal', durationSec: 3.6 });
      }
    }
  }

  function syncPlayerLiveUpgrades(prof) {
    const lp = getLocalPlayer();
    const st = getMatchState();
    if (!lp || !prof) return;
    lp.upgrades = normalizeCoreUpgrades(prof.upgrades);
    if (prof.sinkInventory) {
      lp.repairKits = prof.sinkInventory.repairKits || 0;
      lp.rerollTokens = prof.sinkInventory.rerollTokens || 0;
      if (st) st.sinkInventory = { ...prof.sinkInventory };
    }
    if (st) st.frameMasteryXp = { ...masteryBox.frameMasteryXp };
    const modId = prof.equippedModByFrame?.[lp.frameId] || null;
    lp.equippedMods = modId ? [modId] : [];
    onShowUpgradeEffect(prof);
  }

  const handlers = {
    onUpgradeCoreSystem: (sysId) => {
      ensureAudio(); const prof = getProfileSnapshot(), res = purchaseCoreSystemUpgrade(prof, sysId);
      if (!res.ok) return;
      syncPlayerLiveUpgrades(prof); onPersistProfile({ salvageBank: res.salvageBank, upgrades: res.upgrades });
      hydroAudio?.playUpgradeChime?.();
      wayfindingHud.pushToast({ eyebrow: 'SUIT UPGRADED', title: `${res.label} TIER ${res.newTier}`, sub: 'Your mech is stronger right now!', tone: 'amber', durationSec: 2.8, priority: true });
    },
    onPurchaseModule: (modId) => {
      ensureAudio(); const prof = getProfileSnapshot(), res = purchaseFrameModule(prof, modId);
      if (!res.ok) return;
      onPersistProfile({ salvageBank: res.salvageBank, unlockedMods: { ...prof.unlockedMods } }); onShowUpgradeEffect(prof); hydroAudio?.playUpgradeChime?.();
      wayfindingHud.pushToast({ eyebrow: 'MODULE UNLOCKED', title: (res.label || modId).toUpperCase(), sub: 'Click EQUIP in Signature Modules!', tone: 'cyan', durationSec: 2.8, priority: true });
    },
    onEquipModule: (modId) => {
      ensureAudio(); const prof = getProfileSnapshot(), fid = getLocalPlayer()?.frameId || prof?.selectedFrameId || 'breaker';
      const res = equipFrameModule(prof, fid, modId);
      if (!res.ok) return;
      syncPlayerLiveUpgrades(prof); onPersistProfile({ equippedModByFrame: { ...prof.equippedModByFrame } }); hydroAudio?.playCoachTick?.();
    },
    onCraftWeapon: (weaponId) => {
      ensureAudio(); const prof = getProfileSnapshot(), st = getMatchState();
      if (!st?.v8Campaign) return;
      const res = craftWeaponBlueprint(prof, st.v8Campaign, weaponId);
      if (!res.ok) return;
      onPersistProfile({ salvageBank: res.salvageBank }); onSaveV8Campaign(st.v8Campaign); onShowUpgradeEffect(prof); hydroAudio?.playUpgradeChime?.();
      wayfindingHud.pushToast({ eyebrow: 'WEAPON CRAFTED', title: weaponId.replace(/_/g, ' ').toUpperCase(), sub: 'Ready to equip in Hangar!', tone: 'cyan', durationSec: 3.0, priority: true });
    },
    onTrackQuest: (questId) => {
      ensureAudio(); const st = getMatchState();
      if (!st?.v12Quests) return;
      st.v12Quests.trackedQuestId = st.v12Quests.trackedQuestId === questId ? null : questId;
      onSaveV8Campaign(st.v8Campaign); immersion3D.triggerBreadcrumbTrail(8.5); hydroAudio?.playCoachTick?.();
    },
    onClaimDrop: () => {
      ensureAudio(); const prof = getProfileSnapshot(), fid = getLocalPlayer()?.frameId || prof?.selectedFrameId || 'breaker';
      if (!prof) return; prof.frameMasteryXp = masteryBox.frameMasteryXp;
      const res = claimSupplyDrop(prof, rewards, getMatchState()?.seed || 42, fid);
      if (!res.ok) return;
      masteryBox.frameMasteryXp = normalizeFrameMasteryXp(prof.frameMasteryXp);
      masteryDirty = true; saveV12Rewards(rewards); syncPlayerLiveUpgrades(prof); handleRewardEvents(res.events); flushMastery(true);
      onPersistProfile({ salvageBank: res.salvageBank, sinkInventory: { ...prof.sinkInventory }, frameMasteryXp: { ...masteryBox.frameMasteryXp } }); hydroAudio?.playRewardChime?.();
      wayfindingHud.pushToast({ eyebrow: 'SUPPLY DROP OPENED', title: `+${res.salvage} CR · +${res.xp} XP`, sub: res.repairKits ? '+1 Repair Kit added!' : '+1 Reroll Token added!', tone: 'teal', durationSec: 3.2 });
    },
    onClaimDaily: () => {
      ensureAudio(); const prof = getProfileSnapshot(), fid = getLocalPlayer()?.frameId || prof?.selectedFrameId || 'breaker';
      if (!prof) return; prof.frameMasteryXp = masteryBox.frameMasteryXp;
      const res = claimDailyStreakReward(prof, rewards, utcDay(), fid);
      if (!res.ok) return;
      masteryBox.frameMasteryXp = normalizeFrameMasteryXp(prof.frameMasteryXp);
      masteryDirty = true; saveV12Rewards(rewards); syncPlayerLiveUpgrades(prof); handleRewardEvents(res.events); flushMastery(true);
      onPersistProfile({ salvageBank: res.salvageBank, sinkInventory: { ...prof.sinkInventory }, frameMasteryXp: { ...masteryBox.frameMasteryXp } }); hydroAudio?.playLevelUp?.();
      wayfindingHud.pushToast({ eyebrow: `DAY ${res.day} STREAK`, title: `+${res.reward.salvage} CR · +${res.reward.xp} XP`, sub: 'Come back tomorrow for bigger loot!', tone: 'amber', durationSec: 3.4 });
    },
    onClaimLevel: (lv) => {
      ensureAudio(); const prof = getProfileSnapshot(), res = claimLevelReward(prof, rewards, lv);
      if (!res.ok) return;
      saveV12Rewards(rewards); syncPlayerLiveUpgrades(prof);
      onPersistProfile({ salvageBank: res.salvageBank, sinkInventory: { ...prof.sinkInventory }, unlockedLiveries: [...(prof.unlockedLiveries || ['pelagic_standard'])] }); hydroAudio?.playLevelUp?.();
      wayfindingHud.pushToast({ eyebrow: `LEVEL ${lv} REWARD`, title: res.reward.label, sub: 'Added straight to your account!', tone: 'amber', durationSec: 3.4 });
    },
    onClaimBounty: (bountyId) => {
      ensureAudio(); const prof = getProfileSnapshot(), fid = getLocalPlayer()?.frameId || prof?.selectedFrameId || 'breaker';
      if (!prof) return; prof.frameMasteryXp = masteryBox.frameMasteryXp;
      const res = claimBountyReward(prof, rewards, bountyId, getMatchState()?.seed || 2026, utcDay(), fid);
      if (!res.ok) { if (res.reason === 'daily_cap') wayfindingHud.pushToast({ eyebrow: 'DAILY CAP REACHED', title: '12/12 BOUNTIES CLAIMED', sub: 'Come back tomorrow for fresh bounties!', tone: 'cyan', durationSec: 3.2 }); return; }
      masteryBox.frameMasteryXp = normalizeFrameMasteryXp(prof.frameMasteryXp);
      masteryDirty = true; saveV12Rewards(rewards); handleRewardEvents(res.events); flushMastery(true);
      onPersistProfile({ salvageBank: res.salvageBank, frameMasteryXp: { ...masteryBox.frameMasteryXp } }); hydroAudio?.playRewardChime?.();
      wayfindingHud.pushToast({ eyebrow: 'BOUNTY CLAIMED', title: `+${res.claimed.rewardCr} CR · +${res.claimed.rewardXp} XP`, sub: `New Bounty: ${res.nextBounty.label}`, tone: 'teal', durationSec: 3.6 });
    },
    onSetDifficulty: (diffId) => {
      ensureAudio(); const st = getMatchState(), spec = applyDifficultyToMatchState(st, diffId);
      if (st?.v8Campaign) onSaveV8Campaign(st.v8Campaign);
      hydroAudio?.playCoachTick?.(); wayfindingHud.pushToast({ eyebrow: 'DIFFICULTY SET', title: spec.label, sub: spec.desc, tone: 'cyan', durationSec: 2.8 });
    },
  };

  function canAffordAnyUpgrade(prof, st) {
    if (!prof) return false;
    const bank = Number(prof.salvageBank) || 0;
    const curSuit = st?.v8Campaign?.suitPressureTier || prof.suitPressureTier || 1;
    const nextSuit = getNextSuitPressureSpec(curSuit);
    if (nextSuit && checkV16SuitUpgradeGate(prof, st?.v8Campaign, st?.v16Inventory, nextSuit.tier, st?.v16Caves).ok) return true;
    const up = normalizeCoreUpgrades(prof.upgrades);
    return V12_CORE_SYSTEM_ORDER.some((id) => (up[id] || 0) < 5 && bank >= computeCoreSystemCost(id, up[id] || 0) * 1.45);
  }

  let lastOceanX = 1e9, lastOceanZ = 1e9, cachedBiomeId = 'coral_shelf';
  function update({ dt = 0.016, elapsedSec = 0, events = [], inTitleMode = true, isPaused = false, deckOpen = false, hangarInspect = false, cinematicFrozen = false, showGuidance = true, highVisibility = false, camera = null } = {}) {
    v13Ctrl.update({ dt, elapsedSec, events, inTitleMode, isPaused, deckOpen, hangarInspect, cinematicFrozen, camera });
    const st = getMatchState();
    const lp = getLocalPlayer();
    const prof = getProfileSnapshot();
    const activePlay = Boolean(!inTitleMode && !isPaused && !deckOpen && !cinematicFrozen && lp);

    wayfindingHud.setVisible(activePlay);
    visorFx.setVisible(activePlay);
    if (activePlay) ensureAudio();

    if (activePlay && !coachStartedForSession && st?.v8Campaign?.active && (st.v8Campaign.completedMissionIds?.length || 0) === 0) {
      let alreadyDone = false;
      try { alreadyDone = localStorage.getItem('ironreef_v12_coach_done') === '1'; } catch (_) {}
      coachStartedForSession = true;
      if (!alreadyDone) wayfindingHud.startCoach();
    }

    const waypoint = st && lp ? resolveUnifiedWaypoint(st, lp) : null;
    if (activePlay && waypoint && waypoint.id !== lastWaypointId) {
      lastWaypointId = waypoint.id;
    }

    // Track continuous play rewards just from playing!
    if (activePlay && lp) {
      const rewardMult = getDifficultySpec(st?.v12Difficulty).rewardMult;
      activeDiveAccum += dt;
      if (activeDiveAccum >= 5.0) {
        masteryDirty = true;
        handleRewardEvents(recordPlayActivity(rewards, masteryBox, 'diveSec', 5, { frameId: lp.frameId, rewardMult }));
        if (st) st.frameMasteryXp = { ...masteryBox.frameMasteryXp };
        activeDiveAccum = 0;
      }
      if (hasLastPos) {
        const dMoved = Math.hypot(lp.pos[0] - lastPlayerPos[0], lp.pos[1] - lastPlayerPos[1], lp.pos[2] - lastPlayerPos[2]);
        if (dMoved > 0.05 && dMoved < 40) {
          distAccum += dMoved;
          if (dMoved > 0.12) wayfindingHud.advanceCoach('move');
          if (Math.abs(lp.vel?.[1] || 0) > 2.2) wayfindingHud.advanceCoach('depth');
        }
        if (distAccum >= 25) {
          masteryDirty = true;
          handleRewardEvents(recordPlayActivity(rewards, masteryBox, 'distanceM', Math.round(distAccum), { frameId: lp.frameId, rewardMult }));
          if (st) st.frameMasteryXp = { ...masteryBox.frameMasteryXp };
          distAccum = 0;
        }
      }
      lastPlayerPos[0] = lp.pos[0]; lastPlayerPos[1] = lp.pos[1]; lastPlayerPos[2] = lp.pos[2]; hasLastPos = true;
      const nearEnemy = Boolean((st?.enemies || []).some((e) => e?.alive && Math.hypot(e.pos[0] - lp.pos[0], e.pos[2] - lp.pos[2]) <= 95));
      const movedSinceSonarM = hasLastSonar ? Math.hypot(lp.pos[0] - lastSonarX, lp.pos[2] - lastSonarZ) : 999;

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (!ev) continue;
        const r = (t, amt = 1, extra = {}) => { masteryDirty = true; handleRewardEvents(recordPlayActivity(rewards, masteryBox, t, amt, { frameId: lp.frameId, rewardMult, ...extra })); if (st) st.frameMasteryXp = { ...masteryBox.frameMasteryXp }; };
        if (ev.kind === 'acoustic' && ev.event?.type === 'sonar_ping') { immersion3D.triggerBreadcrumbTrail(12.0); wayfindingHud.advanceCoach('sonar'); r('sonar', 1, { enforceAntiSpam: true, simTimeSec: elapsedSec, nearEnemy, movedSinceSonarM }); lastSonarX = lp.pos[0]; lastSonarZ = lp.pos[2]; hasLastSonar = true; }
        else if (ev.kind === 'projectile_fire' && ev.ownerId === lp.id) wayfindingHud.advanceCoach('fire');
        else if (ev.kind === 'enemy_killed') r(ev.isElite ? 'eliteKills' : 'kills');
        else if (ev.kind === 'parry_success' && ev.playerId === lp.id) r('parries');
        else if (ev.kind === 'breach_rip' && ev.attackerId === lp.id) r('breachRips');
        else if (ev.kind === 'vault_claimed') { r('vaults'); r('salvage', ev.salvage || 250); }
        else if (ev.kind === 'mine_detonated') r('mines');
        else if (ev.kind === 'steam_vent_flush' && ev.playerId === lp.id) { visorFx.triggerWaterSplash(0.55); r('steamVents', 1, { enforceAntiSpam: true, heatBeforeVent: prevWeaponHeat }); }
        else if (ev.kind === 'hydro_launch' && ev.playerId === lp.id) { visorFx.triggerWaterSplash(0.75); r('hydroLaunch'); }
        else if (ev.kind === 'v8_poi_discovered') { hydroAudio?.playQuestComplete?.(); wayfindingHud.pushToast({ eyebrow: 'LANDMARK FOUND', title: ev.name, sub: `+${ev.rewardSalvage || 0} CR · +90 Pilot XP`, tone: 'cyan', durationSec: 3.6 }); r('pois'); r('salvage', ev.rewardSalvage || 0); }
        else if (ev.kind === 'v8_mission_complete') { hydroAudio?.playLevelUp?.(); wayfindingHud.pushToast({ eyebrow: 'MISSION COMPLETE', title: ev.title, sub: `+${ev.rewardSalvage || 0} CR · +220 Pilot XP`, tone: 'amber', durationSec: 4.8 }); r('missions'); r('salvage', ev.rewardSalvage || 0); }
        else if (ev.kind === 'v12_side_quest_complete') {
          hydroAudio?.playQuestComplete?.();
          if (prof) {
            prof.salvageBank = Math.max(0, Number(prof.salvageBank) || 0) + (ev.rewardCr || 0);
            if (ev.rewardRepairKits) { prof.sinkInventory ||= { repairKits: 0, relicInsurance: 0, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 }; prof.sinkInventory.repairKits = Math.min(6, (prof.sinkInventory.repairKits || 0) + ev.rewardRepairKits); }
            syncPlayerLiveUpgrades(prof); onPersistProfile({ salvageBank: prof.salvageBank, sinkInventory: { ...prof.sinkInventory } });
          }
          wayfindingHud.pushToast({ eyebrow: 'SIDE QUEST COMPLETE', title: ev.title, sub: `+${ev.rewardCr} CR · +${ev.rewardXp} XP`, tone: 'teal', durationSec: 4.2 }); r('sideQuests'); r('salvage', ev.rewardCr || 0);
          if (st?.v8Campaign) onSaveV8Campaign(st.v8Campaign);
        }
      }
      prevWeaponHeat = Number(lp.weaponHeat) || 0;

      if (elapsedSec - lastSaveSec >= 30 && (isPaused || deckOpen || inTitleMode)) {
        lastSaveSec = elapsedSec;
        if (rewardsDirty) { saveV12Rewards(rewards); rewardsDirty = false; }
        flushMastery();
      }
      if (masteryDirty) rewardsDirty = true;
    }

    // Visual & Audio Immersion updates
    if (lp) {
      const spd = Array.isArray(lp.vel) ? Math.hypot(lp.vel[0], lp.vel[1], lp.vel[2]) : 0;
      if (st && Math.hypot(lp.pos[0] - lastOceanX, lp.pos[2] - lastOceanZ) > 2.0) {
        lastOceanX = lp.pos[0]; lastOceanZ = lp.pos[2];
        cachedBiomeId = sampleOceanWorld(lp.pos[0], lp.pos[2], st.seed)?.biomeId || 'coral_shelf';
      }
      immersion3D.update({ dt, elapsedSec, player: lp, floatingOrigin, waypoint, inTitleMode: inTitleMode || deckOpen, seed: st?.seed || 1337 });
      visorFx.update({ biomeId: cachedBiomeId, depthM: lp.depthM || 0, dt, highVisibility });
      hydroAudio?.update?.(spd, lp.depthM || 0, activePlay);
    }

    wayfindingHud.update({
      waypoint, player: lp, state: st, camera, floatingOrigin, dt, elapsedSec,
      showGuidance: Boolean(showGuidance && !st?.v14Events?.riftActive),
      unclaimedRewards: countUnclaimedRewards(rewards, utcDay()),
      canUpgrade: canAffordAnyUpgrade(prof, st),
    });
    return waypoint;
  }

  return {
    rewards,
    wayfindingHud,
    syncPlayerLiveUpgrades,
    handlers: { ...handlers, ...v13Ctrl.handlers },
    update,
    getSnapshotExtras: () => {
      const st = getMatchState(), lp = getLocalPlayer(), lv = computePilotLevelFromXp(rewards.pilotXp);
      return { v12Rewards: rewards, v12Quests: st?.v12Quests || null, v13Campaign: st?.v13Campaign || null, v13Skills: st?.v13Skills || null, v13Combo: st?.v13Combo || null, v14Events: st?.v14Events || null, v15Crafting: st?.v15Crafting || null, difficulty: st?.v12Difficulty || 'standard', activeWaypoint: st && lp ? resolveUnifiedWaypoint(st, lp) : null, pilotLevel: lv.level, pilotTitle: lv.title, unclaimedRewards: countUnclaimedRewards(rewards, utcDay()) };
    },
    onDeckOpened: (tab) => { ensureAudio(); wayfindingHud.advanceCoach('menus'); if (tab === 'rewards') saveV12Rewards(rewards); flushMastery(); },
    onSuitUpgraded: (newTier) => { ensureAudio(); onShowUpgradeEffect(getProfileSnapshot()); hydroAudio?.playUpgradeChime?.(); wayfindingHud.pushToast({ eyebrow: 'SUIT HULL UPGRADED', title: `MK ${newTier} PRESSURE SHELL`, sub: 'Deeper abyss zones unlocked!', tone: 'amber', durationSec: 3.2 }); },
    getMasteryXp: () => ({ ...masteryBox.frameMasteryXp }),
    isCinematicActive: () => Boolean(v13Ctrl.v14Ctrl?.isCinematicActive?.()),
    skipCinematic: () => v13Ctrl.v14Ctrl?.skipCinematic?.(),
    spawnPopup: (opts) => v13Ctrl.v14Ctrl?.combatUi?.spawnPopup?.(opts),
    getSonarTrailState: () => immersion3D.getTrailState?.() || null,
    triggerHelpCoach: () => wayfindingHud.startCoach(),
    openUpgrades: () => openDeckTab('hangar'),
    openRewards: () => openDeckTab('rewards'),
    resetForMatch: () => { lastWaypointId = null; hasLastPos = false; hasLastSonar = false; immersion3D.reset?.(); v13Ctrl.v14Ctrl.resetForMatch(); },
    destroy: () => { saveV12Rewards(rewards); flushMastery(); v13Ctrl.destroy(); wayfindingHud.destroy(); visorFx.destroy(); immersion3D.dispose(); hydroAudio?.dispose(); },
  };
}
