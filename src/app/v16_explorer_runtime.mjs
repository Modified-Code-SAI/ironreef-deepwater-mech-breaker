// Ironreef v16.0: Abyssal Explorer Runtime Coordinator (<= 220 LOC).
// Wires Prologue Illustrated Storyboard, Gated Explorer Progression (Ores + Credits + Milestones),
// Rare Mineral Selling, Repair Kit Fabrication, Mining Beam Audio & v16 Explorer Event Toasts.

import { V16_ORE_CATALOG, craftRepairKitFromOre, sellOreForCredits } from '../sim/v16_caves_and_mining.mjs';
import { purchaseV16CoreUpgrade, purchaseV16SuitUpgrade } from '../sim/v16_explorer_economy.mjs';
import { V12_SIDE_QUESTS } from '../sim/v12_wayfinding_and_quests.mjs';
import { createV16StoryCinematics } from '../ui/v16_story_cinematics.mjs';

export function createV16ExplorerRuntime({
  overlayRoot = null,
  audioStudio = null,
  getLayeredAudio = () => null,
  v12Ctrl = null,
  cameraCtrl = null,
  getMatchState = () => null,
  getLocalPlayer = () => null,
  getProfileSnapshot = () => null,
  getSavedV8 = () => null,
  onPersistProfile = () => {},
  onPersistMatch = () => {},
  onSaveV8Campaign = () => {},
  onPrologueDone = () => {},
} = {}) {
  const storyCinematics = createV16StoryCinematics({
    mountEl: overlayRoot,
    onStart: () => {
      audioStudio?.setPausedDuck?.(true);
    },
    onFinish: ({ skipped } = {}) => {
      audioStudio?.setPausedDuck?.(false);
      cameraCtrl?.resetGameplaySnap?.();
      onPrologueDone({ skipped });
    },
  });

  let miningPulseAccum = 0;

  function toast(payload) {
    v12Ctrl?.wayfindingHud?.pushToast?.(payload);
  }

  function syncInvToSave(st) {
    if (st?.v8Campaign && st?.v16Inventory) {
      st.v8Campaign.v16Inventory = { ...st.v16Inventory };
      onSaveV8Campaign(st.v8Campaign);
    }
  }

  function formatMissingRequirement(miss) {
    if (!miss) return { title: 'REQUIREMENTS NOT MET', sub: 'Explore caves & gather salvage' };
    if (miss.kind === 'credits') {
      return { title: `NEED ${miss.need} CR`, sub: `Have ${Math.round(miss.have)}/${miss.need} CR · Bank at Dive-Bell or Sell Ore` };
    }
    if (miss.kind === 'ore') {
      return { title: `NEED ${miss.need} ${String(miss.label || miss.id).toUpperCase()}`, sub: `Have ${miss.have}/${miss.need} · Hold [F] on crystal nodes to mine` };
    }
    return { title: 'MILESTONE REQUIRED', sub: String(miss.label || `Discover ${miss.need} POIs/Caves`) };
  }

  function onUpgradeSuit() {
    const prof = getProfileSnapshot();
    const st = getMatchState();
    const lp = getLocalPlayer();
    const saved = getSavedV8();
    if (!prof) return;
    const inv = st?.v16Inventory || saved?.v16Inventory || {};
    const res = purchaseV16SuitUpgrade(prof, st?.v8Campaign || saved, inv, st?.v16Caves || null);
    if (!res.ok) {
      if (res.reason !== 'maxed') {
        const msg = formatMissingRequirement(res.missing?.[0]);
        toast({ eyebrow: 'SUIT UPGRADE LOCKED', title: msg.title, sub: msg.sub, tone: 'cyan', durationSec: 3.4 });
      }
      return;
    }
    if (saved) saved.suitPressureTier = res.newTier;
    if (lp) lp.suitPressureTier = res.newTier;
    syncInvToSave(st);
    onPersistProfile({ salvageBank: res.salvageBank });
    getLayeredAudio()?.playDeckOpen?.();
    v12Ctrl?.onSuitUpgraded?.(res.newTier);
  }

  function onUpgradeCoreSystem(sysId) {
    const prof = getProfileSnapshot();
    const st = getMatchState();
    if (!prof) return;
    const inv = st?.v16Inventory || getSavedV8()?.v16Inventory || null;
    const res = purchaseV16CoreUpgrade(prof, sysId, inv);
    if (!res.ok) {
      if (res.reason !== 'maxed') {
        const msg = formatMissingRequirement(res.missing?.[0]);
        toast({ eyebrow: 'SYSTEM UPGRADE LOCKED', title: msg.title, sub: msg.sub, tone: 'cyan', durationSec: 3.2 });
      }
      return;
    }
    syncInvToSave(st);
    v12Ctrl?.syncPlayerLiveUpgrades?.(prof);
    onPersistProfile({ salvageBank: res.salvageBank, upgrades: res.upgrades });
    getLayeredAudio()?.playDeckOpen?.();
    toast({ eyebrow: 'SUIT UPGRADED', title: `${res.label} TIER ${res.newTier}`, sub: 'Systems online across active dive', tone: 'amber', durationSec: 2.8, priority: true });
  }

  function onSellOre(oreId, qty = 1) {
    const prof = getProfileSnapshot();
    const st = getMatchState();
    if (!prof || !st?.v16Inventory) return;
    const res = sellOreForCredits(st.v16Inventory, prof, oreId, qty);
    if (!res.ok) return;
    syncInvToSave(st);
    onPersistProfile({ salvageBank: res.salvageBank });
    getLayeredAudio()?.playMapPing?.();
    toast({ eyebrow: 'MINERAL SOLD', title: `+${res.creditsEarned} CR`, sub: `${res.qtySold}x ${V16_ORE_CATALOG[oreId]?.name || oreId}`, tone: 'teal', durationSec: 2.4 });
  }

  function onCraftRepairKit() {
    const prof = getProfileSnapshot();
    const st = getMatchState();
    if (!prof || !st?.v16Inventory) return;
    const res = craftRepairKitFromOre(st.v16Inventory, prof);
    if (!res.ok) {
      toast({ eyebrow: 'INSUFFICIENT MATERIALS', title: 'NEED 2 QUARTZ + 1 TITANIUM', sub: 'Mine glowing crystals with [F] to fabricate Repair Kits', tone: 'cyan', durationSec: 2.8 });
      return;
    }
    syncInvToSave(st);
    v12Ctrl?.syncPlayerLiveUpgrades?.(prof);
    onPersistProfile({ sinkInventory: { ...prof.sinkInventory } });
    getLayeredAudio()?.playHealChime?.();
    toast({ eyebrow: 'FABRICATOR COMPLETE', title: `REPAIR KIT CRAFTED (${res.repairKits}/6)`, sub: 'Press [4] anytime to repair mech hull', tone: 'teal', durationSec: 2.8 });
  }

  function getActiveSideObjective(st) {
    const qs = st?.v12Quests;
    if (!qs?.trackedQuestId) return null;
    if (Array.isArray(qs.completedQuestIds) && qs.completedQuestIds.includes(qs.trackedQuestId)) return null;
    const q = V12_SIDE_QUESTS.find((item) => item.id === qs.trackedQuestId);
    if (!q) return null;
    return {
      id: q.id,
      title: q.title,
      plainAction: q.plainAction,
      rewardCr: q.rewardCr,
      rewardText: q.rewardRepairKits ? `OPTIONAL · +${q.rewardCr} CR + KIT` : `OPTIONAL · +${q.rewardCr} CR`,
    };
  }

  function update(dt, frameEvents = []) {
    const st = getMatchState();
    const lp = getLocalPlayer();
    const layered = getLayeredAudio();
    if (lp?.miningBeam?.active) {
      miningPulseAccum += dt;
      if (miningPulseAccum >= 0.42) {
        miningPulseAccum = 0;
        layered?.playMiningPulse?.(lp.miningBeam.targetPos || lp.pos, 0.72);
      }
    } else {
      miningPulseAccum = 0.35;
    }

    if (!Array.isArray(frameEvents) || frameEvents.length === 0) return;
    for (let i = 0; i < frameEvents.length; i++) {
      const ev = frameEvents[i];
      if (!ev) continue;
      if (ev.kind === 'v16_ore_mined') {
        syncInvToSave(st);
        toast({ eyebrow: 'MINERAL HARVESTED', title: `+${ev.qty || 1} ${(ev.oreName || ev.oreId || 'ORE').toUpperCase()}`, sub: 'Upgrade Suit in [U/I] or Sell in Craft [K]', tone: 'teal', durationSec: 2.6 });
      } else if (ev.kind === 'v16_cave_discovered') {
        onPersistMatch(st);
        toast({ eyebrow: 'SUBSEA CAVERN CHARTED', title: String(ev.name || 'DEEP CAVERN').toUpperCase(), sub: `+${ev.bonusCr || 0} CR Carried · Rare Crystals Inside`, tone: 'cyan', durationSec: 3.8 });
      } else if (ev.kind === 'v16_fauna_provoked') {
        toast({ eyebrow: 'ABYSSAL MEGAFAUNA PROVOKED', title: String(ev.speciesName || 'LEVIATHAN').toUpperCase(), sub: 'Passive deep-sea giant is now hostile!', tone: 'amber', durationSec: 3.2 });
      } else if (ev.kind === 'dive_bell_banked') {
        onPersistMatch(st);
        const amt = Math.round(Number(ev.bankedSalvage) || 0);
        toast({ eyebrow: 'DIVE-BELL SECURED', title: amt > 0 ? `+${amt} CR BANKED · HULL 100%` : 'HULL & CAPACITOR RESTORED 100%', sub: 'Ascent winch cycled · Open Map [M] to Fast-Travel', tone: 'amber', durationSec: 4.4 });
      }
    }
  }

  return {
    handlers: {
      onUpgradeCoreSystem,
      onSellOre,
      onCraftRepairKit,
    },
    onUpgradeSuit,
    getActiveSideObjective,
    playPrologue: (cb = null) => storyCinematics.playPrologue(cb),
    skipAllCinematics: () => {
      if (storyCinematics.isActive()) storyCinematics.skip();
      v12Ctrl?.skipCinematic?.();
    },
    isCinematicFreezeActive: () => Boolean(storyCinematics.isActive() || v12Ctrl?.isCinematicActive?.()),
    update,
    destroy: () => storyCinematics.destroy(),
  };
}
