// Ironreef v13.0: Sovereign Runtime Controller connecting 5-Act 18-Chapter Campaign,
// 30-Node Skill Trees, Relic Mod Workbench, Physical 3D Loot Beams, Boot Contact Shadow,
// Style/Combo Rank HUD (D->SSS), Branching Story Decisions & Dopamine Audio Chimes.

import {
  V13_STORY_DECISIONS, computeFactionModifiers, resolveStoryDecision,
} from '../sim/v13_sovereign_campaign.mjs';
import {
  V13_SKILL_TREE_NODES, allocateSkillNode, equipRelicMod, overforgeWeapon, respecSkillTree,
} from '../sim/v13_skill_tree_and_loot.mjs';
import { resolveStyleTier } from '../sim/v13_dopamine_combo_engine.mjs';
import { createV13LootAndGroundingVfx } from '../rendering/v13_loot_and_grounding_vfx.mjs';
import { createV13DopamineHud } from '../ui/v13_dopamine_hud.mjs';
import { createV14RuntimeController } from './v14_runtime_controller.mjs';

export function createV13RuntimeController({
  scene, floatingOrigin, cameraCtrl = null, audioStudio = null, assetLoader = null, wayfindingHud = null,
  getMatchState = () => null, getLocalPlayer = () => null, getProfileSnapshot = () => null,
  getRewards = () => null, onPersistProfile = () => {}, onSaveV8Campaign = () => {},
  onShowUpgradeEffect = () => {}, triggerTrail = () => {},
} = {}) {
  const safezoneEl = typeof document !== 'undefined' ? (document.getElementById('hud-safezone') || document.body) : null;
  const lootVfx = scene ? createV13LootAndGroundingVfx(scene) : null;
  const v14Ctrl = createV14RuntimeController({
    scene, floatingOrigin, cameraCtrl, audioStudio, assetLoader, wayfindingHud,
    getMatchState, getLocalPlayer, getProfileSnapshot, onPersistProfile, onSaveV8Campaign,
  });

  function playHarmonicCue(freqHz = 520, rise = 1.35, gain = 0.14) {
    try {
      const ctx = audioStudio?.ctx;
      if (!ctx || ctx.state !== 'running') return;
      const dest = audioStudio.submix?.dryCockpit || ctx.destination;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqHz, now);
      osc.frequency.exponentialRampToValueAtTime(freqHz * rise, now + 0.16);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(gain, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
      osc.connect(g); g.connect(dest);
      osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(now); osc.stop(now + 0.26);
    } catch (_) {}
  }

  const handlers = {
    onAllocateSkill: (nodeId) => {
      const st = getMatchState(), rew = getRewards();
      if (!st?.v13Skills) return;
      const res = allocateSkillNode(st.v13Skills, nodeId, rew?.pilotXp || 0);
      if (!res.ok) return;
      onSaveV8Campaign(st.v8Campaign);
      onShowUpgradeEffect();
      v14Ctrl.audio.playForgeAnvil();
      const nodeMeta = V13_SKILL_TREE_NODES.find((n) => n.id === nodeId);
      const niceLabel = (nodeMeta?.label || nodeId.replace(/_/g, ' ')).toUpperCase();
      wayfindingHud?.pushToast?.({ eyebrow: 'SKILL UNLOCKED', title: niceLabel, sub: `Rank ${res.newRank} · ${res.remainingPoints} pts left`, tone: 'amber', durationSec: 2.6 });
    },
    onRespecSkills: () => {
      const st = getMatchState();
      if (!st?.v13Skills) return;
      respecSkillTree(st.v13Skills);
      onSaveV8Campaign(st.v8Campaign);
      playHarmonicCue(420, 0.85, 0.12);
      wayfindingHud?.pushToast?.({ eyebrow: 'SKILL MATRIX RESET', title: 'ALL POINTS REFUNDED', sub: 'Free respec applied!', tone: 'cyan', durationSec: 2.4 });
    },
    onOverforgeWeapon: (weaponId) => {
      const st = getMatchState(), prof = getProfileSnapshot();
      if (!st?.v13Skills || !prof) return;
      const fMods = computeFactionModifiers(st.v13Campaign?.factionRep);
      const res = overforgeWeapon(st.v13Skills, prof, weaponId, fMods.overforgeDiscount);
      if (!res.ok) return;
      onPersistProfile({ salvageBank: res.salvageBank });
      onSaveV8Campaign(st.v8Campaign);
      onShowUpgradeEffect();
      v14Ctrl.audio.playForgeAnvil();
      wayfindingHud?.pushToast?.({ eyebrow: 'WEAPON OVERFORGED', title: `${weaponId.replace(/_/g, ' ').toUpperCase()} MK ${res.newTier + 1}`, sub: `-${res.alloyCost} Alloy · Permanent firepower boost!`, tone: 'amber', durationSec: 3.0 });
    },
    onEquipRelicMod: (modId) => {
      const st = getMatchState();
      if (!st?.v13Skills) return;
      const res = equipRelicMod(st.v13Skills, modId);
      if (!res.ok) return;
      onSaveV8Campaign(st.v8Campaign);
      playHarmonicCue(480, 1.25, 0.11);
    },
    onTrackApexHunt: (huntId) => {
      const st = getMatchState();
      if (!st?.v13Campaign) return;
      st.v13Campaign.trackedHuntId = st.v13Campaign.trackedHuntId === huntId ? null : huntId;
      onSaveV8Campaign(st.v8Campaign);
      triggerTrail(10.0);
      playHarmonicCue(460, 1.3, 0.12);
    },
    onResolveDecision: (decisionId, optionId) => {
      const st = getMatchState(), prof = getProfileSnapshot();
      if (!st?.v13Campaign) return;
      const res = resolveStoryDecision(st.v13Campaign, decisionId, optionId, prof, st.v13Skills);
      if (!res.ok) return;
      if (prof && res.option?.salvageBonus) onPersistProfile({ salvageBank: prof.salvageBank });
      onSaveV8Campaign(st.v8Campaign);
      playHarmonicCue(580, 1.5, 0.16);
      wayfindingHud?.pushToast?.({ eyebrow: 'DECISION RECORDED', title: res.option.label.toUpperCase(), sub: `${res.option.sub}`, tone: 'teal', durationSec: 4.0 });
    },
  };

  const dopamineHud = createV13DopamineHud({
    mountEl: safezoneEl,
    onChooseDecision: (did, oid) => handlers.onResolveDecision(did, oid),
  });

  function update({ dt = 0.016, elapsedSec = 0, events = [], inTitleMode = true, isPaused = false, deckOpen = false, hangarInspect = false, cinematicFrozen = false, camera = null } = {}) {
    v14Ctrl.update({ dt, elapsedSec, events, inTitleMode, isPaused, deckOpen, hangarInspect, cinematicFrozen, camera });
    const st = getMatchState();
    const lp = getLocalPlayer();
    const prof = getProfileSnapshot();
    const activePlay = Boolean(!inTitleMode && !isPaused && !deckOpen && !cinematicFrozen && lp);

    dopamineHud.setVisible(activePlay);
    lootVfx?.update({
      dt, elapsedSec, player: lp, floatingOrigin,
      lootDrops: st?.v13Combo?.worldLootDrops || [],
      inTitleMode, hangarInspect, seed: st?.seed || 1337,
    });

    if (activePlay && st?.v13Combo) {
      const tier = resolveStyleTier(st.v13Combo.score);
      dopamineHud.updateCombo(tier, st.v13Combo, dt);
      const pendingId = st.v13Campaign?.pendingDecisionId;
      if (pendingId && V13_STORY_DECISIONS[pendingId]) {
        dopamineHud.showDecision(V13_STORY_DECISIONS[pendingId]);
      } else {
        dopamineHud.hideDecision();
      }
    }

    if (activePlay && Array.isArray(events)) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (!ev) continue;
        if (ev.kind === 'v13_style_rank_up') {
          v14Ctrl.audio.playStyleRankUp(Math.round(((ev.mult || 1) - 1) * 4));
          dopamineHud.showStreakCallout(`${ev.grade} RANK · ${ev.title} (${ev.mult.toFixed(1)}X)`, ev.colorHex, 2.2);
        } else if (ev.kind === 'v13_killstreak') {
          playHarmonicCue(660, 1.45, 0.15);
          dopamineHud.showStreakCallout(`${ev.callout} · ${ev.streak}X STREAK`, '#F59E0B', 2.6);
        } else if (ev.kind === 'v13_loot_picked' && ev.drop) {
          const d = ev.drop;
          lootVfx?.triggerPickupBurst(ev.pos || lp?.pos, d.colorHex, floatingOrigin, st?.seed || 1337);
          const isJackpot = d.rarityId === 'mythic' || d.rarityId === 'sovereign' || d.rarityId === 'abyssal';
          playHarmonicCue(isJackpot ? 720 : 520, isJackpot ? 1.7 : 1.3, isJackpot ? 0.17 : 0.11);
          if (prof && d.salvageCr > 0) {
            const mult = resolveStyleTier(st?.v13Combo?.score || 0).mult;
            const cr = Math.round(d.salvageCr * mult);
            prof.salvageBank = Math.max(0, Number(prof.salvageBank) || 0) + cr;
            onPersistProfile({ salvageBank: prof.salvageBank });
          }
          wayfindingHud?.pushToast?.({
            eyebrow: `${d.rarityLabel} LOOT ACQUIRED`,
            title: d.isDuplicate ? `+${ev.alloyGained} REFINED ALLOY` : d.modLabel.toUpperCase(),
            sub: `+${d.salvageCr} CR · Socket in Skills [U]`,
            tone: isJackpot ? 'amber' : 'teal',
            durationSec: isJackpot ? 4.0 : 2.8,
          });
          onSaveV8Campaign(st?.v8Campaign);
        } else if (ev.kind === 'v13_chapter_complete') {
          playHarmonicCue(620, 1.8, 0.18);
          if (prof && ev.rewardSalvage) {
            prof.salvageBank = Math.max(0, Number(prof.salvageBank) || 0) + ev.rewardSalvage;
            onPersistProfile({ salvageBank: prof.salvageBank });
          }
          if (st?.v13Skills) {
            st.v13Skills.bonusSkillPoints = (st.v13Skills.bonusSkillPoints || 0) + (ev.rewardSkillPoints || 1);
            st.v13Skills.refinedAlloy = (st.v13Skills.refinedAlloy || 0) + (ev.alloyBonus || 20);
          }
          wayfindingHud?.pushToast?.({
            eyebrow: `${ev.act} · CHAPTER ${ev.chapterNum} COMPLETE`,
            title: ev.title.toUpperCase(),
            sub: `+${ev.rewardSalvage} CR · +${ev.rewardSkillPoints || 1} Skill Pt · +${ev.alloyBonus || 20} Alloy`,
            tone: 'amber', durationSec: 5.0,
          });
          onSaveV8Campaign(st?.v8Campaign);
        } else if (ev.kind === 'v13_apex_hunt_complete') {
          playHarmonicCue(740, 1.8, 0.18);
          if (prof && ev.rewardCr) {
            prof.salvageBank = Math.max(0, Number(prof.salvageBank) || 0) + ev.rewardCr;
            onPersistProfile({ salvageBank: prof.salvageBank });
          }
          if (st?.v13Skills) {
            st.v13Skills.bonusSkillPoints = (st.v13Skills.bonusSkillPoints || 0) + 1;
            st.v13Skills.refinedAlloy = (st.v13Skills.refinedAlloy || 0) + (ev.rewardAlloy || 15);
          }
          wayfindingHud?.pushToast?.({
            eyebrow: 'APEX HUNT SLAIN',
            title: ev.title.toUpperCase(),
            sub: `+${ev.rewardCr} CR · +${ev.rewardAlloy} Alloy · +1 Skill Pt`,
            tone: 'amber', durationSec: 4.8,
          });
          onSaveV8Campaign(st?.v8Campaign);
        }
      }
    }
  }

  return {
    handlers: { ...handlers, ...v14Ctrl.handlers },
    v14Ctrl,
    update,
    destroy: () => { v14Ctrl.destroy(); dopamineHud.destroy(); lootVfx?.dispose(); },
  };
}
