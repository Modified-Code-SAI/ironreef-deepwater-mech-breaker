// Ironreef v14.0: Abyssal Spectacle Runtime Controller.
// Connects Deep-Ocean Landmark Architecture & Title Pelagic Manta,
// Pooled 3D-to-Screen Combat Damage Numbers, Skippable Boss/Chapter Letterbox Cinematics,
// Dynamic Mid-Dive World Events, Endless Abyssal Rift & Adaptive Harmonic Audio (<= 220 LOC).

import { startV14EndlessRift, stopV14EndlessRift, triggerV14WorldEvent } from '../sim/v14_events_and_rift.mjs';
import { infuseRelicMod, saveLoadoutPreset, synthesizeTargetedRelicMod } from '../sim/v15_crafting_and_loadouts.mjs';
import { computeFactionModifiers } from '../sim/v13_sovereign_campaign.mjs';
import { createV14AbyssalLandmarks } from '../world/v14_abyssal_landmarks.mjs';
import { createV14CombatPopupsAndCinematics } from '../ui/v14_combat_popups_and_cinematics.mjs';
import { createV15BossHudAndVignette } from '../ui/v15_boss_hud_and_vignette.mjs';
import { createV14DopamineAudio } from '../audio/v14_dopamine_audio.mjs';

const BOSS_CINEMA_META = Object.freeze({
  kraken_core: Object.freeze({ eyebrow: 'APEX LEVIATHAN ENGAGED', title: 'AEGIS KRAKEN-CORE', sub: 'Shatter orbital pylons to expose the thermal reactor core', hex: '#F59E0B' }),
  charybdis_leviathan: Object.freeze({ eyebrow: 'HADAL SOVEREIGN BOSS', title: 'CHARYBDIS LEVIATHAN', sub: 'Counter Maelstrom Vortex with Mag-Anchor [C] · Rip weak points [RMB]', hex: '#F43F5E' }),
});

export function createV14RuntimeController({
  scene, floatingOrigin, audioStudio = null, assetLoader = null, wayfindingHud = null,
  getMatchState = () => null, getLocalPlayer = () => null, getProfileSnapshot = () => null,
  onPersistProfile = () => {}, onSaveV8Campaign = () => {},
} = {}) {
  const safezoneEl = typeof document !== 'undefined' ? (document.getElementById('hud-safezone') || document.body) : null;
  const landmarks = scene ? createV14AbyssalLandmarks(scene, floatingOrigin, { seed: getMatchState()?.seed || 1337, assetLoader }) : null;
  const combatUi = createV14CombatPopupsAndCinematics({ mountEl: safezoneEl });
  const bossHud = createV15BossHudAndVignette({ mountEl: safezoneEl });
  const dopamineAudio = createV14DopamineAudio(audioStudio);
  const announcedBossIds = new Set();

  const handlers = {
    onStartEndlessRift: (floorNum = null) => {
      const st = getMatchState();
      if (!st?.v14Events) return;
      const res = startV14EndlessRift(st, floorNum);
      if (!res.ok) return;
      const cm = typeof document !== 'undefined' ? document.getElementById('ir-v8-comms') : null;
      if (cm) cm.dataset.active = 'false';
      dopamineAudio.playCinematicBramm();
      combatUi.triggerCinematic({
        eyebrow: `ENDLESS ABYSSAL RIFT · FLOOR ${res.floor}`,
        title: res.affix.label,
        subtitle: `Eliminate ${res.goalKills} Rift Hostiles · ${res.affix.desc}`,
        accentHex: '#A855F7', durationSec: 2.8,
      });
    },
    onStopEndlessRift: () => {
      const st = getMatchState();
      if (!st?.v14Events) return;
      stopV14EndlessRift(st);
      wayfindingHud?.pushToast?.({ eyebrow: 'RIFT EXTRACTED', title: 'RETURNED TO OPEN OCEAN', sub: `Best Record: Floor ${st.v14Events.bestRiftFloor}`, tone: 'cyan', durationSec: 2.6 });
    },
    onTriggerWorldEvent: (eventId = null) => {
      const st = getMatchState();
      if (!st?.v14Events) return;
      const res = triggerV14WorldEvent(st, eventId);
      if (!res.ok) return;
      dopamineAudio.playCinematicBramm();
      combatUi.triggerCinematic({
        eyebrow: 'DYNAMIC WORLD EVENT',
        title: res.event.title,
        subtitle: res.event.subtitle,
        accentHex: res.event.colorHex, durationSec: 2.6,
      });
    },
    onSynthesizeRelic: (slot = 'weapon') => {
      const st = getMatchState(), prof = getProfileSnapshot();
      if (!st?.v15Crafting || !st?.v13Skills || !prof) return;
      const fMods = computeFactionModifiers(st.v13Campaign?.factionRep);
      const res = synthesizeTargetedRelicMod(st.v15Crafting, st.v13Skills, prof, slot, { seed: st.seed || 1337, discount: fMods.overforgeDiscount });
      if (!res.ok) return;
      onPersistProfile({ salvageBank: res.salvageBank });
      onSaveV8Campaign(st.v8Campaign);
      dopamineAudio.playLootChime(res.mod.rarity);
      wayfindingHud?.pushToast?.({
        eyebrow: `${res.rarity.label} RELIC SYNTHESIZED`,
        title: res.mod.label.toUpperCase(),
        sub: res.isDuplicate ? `Duplicate · +${res.refundAlloy} Alloy refunded` : `${res.mod.desc} · Ready to socket!`,
        tone: res.mod.rarity === 'mythic' || res.mod.rarity === 'sovereign' ? 'amber' : 'teal', durationSec: 3.4,
      });
    },
    onInfuseRelic: (modId) => {
      const st = getMatchState(), prof = getProfileSnapshot();
      if (!st?.v15Crafting || !st?.v13Skills || !prof) return;
      const fMods = computeFactionModifiers(st.v13Campaign?.factionRep);
      const res = infuseRelicMod(st.v15Crafting, st.v13Skills, prof, modId, { discount: fMods.overforgeDiscount });
      if (!res.ok) return;
      onPersistProfile({ salvageBank: res.salvageBank });
      onSaveV8Campaign(st.v8Campaign);
      dopamineAudio.playForgeAnvil();
      wayfindingHud?.pushToast?.({
        eyebrow: 'RELIC MOD INFUSED',
        title: `AWAKENING LV ${res.newInfusionTier + 1}`,
        sub: `+${res.newInfusionTier * 25}% Permanent Relic Power`, tone: 'amber', durationSec: 2.8,
      });
    },
    onSaveBuildPreset: (idx) => {
      const st = getMatchState(), lp = getLocalPlayer();
      if (!st?.v15Crafting || !lp) return;
      const res = saveLoadoutPreset(st.v15Crafting, Number(idx), {
        frameId: lp.frameId, primaryId: lp.equippedPrimaryId, ordnanceId: lp.equippedOrdnanceId,
        equippedRelicMods: st.v13Skills?.equippedRelicMods,
      });
      if (!res.ok) return;
      onSaveV8Campaign(st.v8Campaign);
      dopamineAudio.playForgeAnvil();
      wayfindingHud?.pushToast?.({ eyebrow: 'LOADOUT SAVED', title: res.preset.name, sub: `${res.preset.frameId.toUpperCase()} build locked in slot ${Number(idx) + 1}`, tone: 'cyan', durationSec: 2.4 });
    },
  };

  function update({ dt = 0.016, elapsedSec = 0, events = [], inTitleMode = true, isPaused = false, deckOpen = false, hangarInspect = false, camera = null } = {}) {
    const st = getMatchState();
    const lp = getLocalPlayer();
    const prof = getProfileSnapshot();
    const activePlay = Boolean(!inTitleMode && !isPaused && !deckOpen && lp);

    landmarks?.update({ dt, elapsedSec, playerPos: lp?.pos || null, camera, inTitleMode, hangarInspect, riftActive: Boolean(st?.v14Events?.riftActive) });
    combatUi.setVisible(activePlay);
    bossHud.setVisible(activePlay);
    if (activePlay) {
      combatUi.update({ dt, camera, floatingOrigin, v14Events: st?.v14Events || null });
      bossHud.update({ dt, state: st, player: lp, styleScore: st?.v13Combo?.score || 0 });

      // Trigger one-time dramatic Boss Intro cinematic when engaging Kraken / Charybdis within 95m
      if (Array.isArray(st?.enemies)) {
        for (let i = 0; i < st.enemies.length; i++) {
          const e = st.enemies[i];
          if (!e?.alive || announcedBossIds.has(e.id)) continue;
          const bMeta = BOSS_CINEMA_META[e.archetype];
          if (!bMeta) continue;
          const d = Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]);
          if (d <= 95) {
            announcedBossIds.add(e.id);
            dopamineAudio.playCinematicBramm();
            combatUi.triggerCinematic({ eyebrow: bMeta.eyebrow, title: bMeta.title, subtitle: bMeta.sub, accentHex: bMeta.hex, durationSec: 2.8 });
          }
        }
      }

      if (Array.isArray(events)) {
        for (let i = 0; i < events.length; i++) {
          const ev = events[i];
          if (!ev) continue;
          if (ev.kind === 'v14_dmg_number' && ev.pos) {
            combatUi.spawnPopup({
              text: ev.isCrit ? `${ev.damage} CRIT!` : `${ev.damage}`,
              worldPos: ev.pos, tone: ev.isCrit ? 'crit' : 'normal', durationSec: ev.isCrit ? 1.05 : 0.78,
            });
            if (ev.isCrit) dopamineAudio.playCritPing(false);
            if (ev.staggeredNow) {
              combatUi.spawnPopup({ text: 'STAGGERED!', worldPos: [ev.pos[0], ev.pos[1] + 1.1, ev.pos[2]], tone: 'breach', durationSec: 1.15 });
            }
          } else if (ev.kind === 'breach_rip' && ev.attackerId === lp.id && ev.pos) {
            combatUi.spawnPopup({ text: `BREACH +${Math.round(ev.damage || 180)}`, worldPos: ev.pos, tone: 'breach', durationSec: 1.2 });
            dopamineAudio.playCritPing(true);
          } else if (ev.kind === 'parry_success' && ev.playerId === lp.id) {
            combatUi.spawnPopup({ text: 'PERFECT PARRY!', worldPos: [lp.pos[0], lp.pos[1] + 2.4, lp.pos[2]], tone: 'parry', durationSec: 1.15 });
            bossHud.triggerParryFlash();
            dopamineAudio.playCritPing(true);
          } else if (ev.kind === 'v13_loot_picked' && ev.drop) {
            dopamineAudio.playLootChime(ev.drop.rarityId);
            if (ev.drop.rarityId === 'mythic' || ev.drop.rarityId === 'sovereign') {
              combatUi.spawnPopup({ text: `${ev.drop.rarityLabel} RELIC!`, worldPos: [lp.pos[0], lp.pos[1] + 2.6, lp.pos[2]], tone: 'loot', durationSec: 1.35 });
            }
          } else if (ev.kind === 'v14_event_started') {
            dopamineAudio.playCinematicBramm();
            combatUi.triggerCinematic({ eyebrow: 'WORLD EVENT ALERT', title: ev.title, subtitle: ev.subtitle, accentHex: ev.colorHex, durationSec: 2.4 });
          } else if (ev.kind === 'v14_event_complete') {
            dopamineAudio.playLootChime('sovereign');
            if (prof && ev.rewardCr) {
              prof.salvageBank = Math.max(0, Number(prof.salvageBank) || 0) + ev.rewardCr;
              onPersistProfile({ salvageBank: prof.salvageBank });
            }
            wayfindingHud?.pushToast?.({
              eyebrow: 'WORLD EVENT COMPLETE', title: ev.title,
              sub: `+${ev.rewardCr} CR · +${ev.rewardAlloy} Alloy · Faction Rep!`, tone: 'amber', durationSec: 4.2,
            });
            onSaveV8Campaign(st?.v8Campaign);
          } else if (ev.kind === 'v14_rift_floor_cleared') {
            dopamineAudio.playCinematicBramm();
            if (prof && ev.rewardCr) {
              prof.salvageBank = Math.max(0, Number(prof.salvageBank) || 0) + ev.rewardCr;
              onPersistProfile({ salvageBank: prof.salvageBank });
            }
            combatUi.triggerCinematic({
              eyebrow: `ABYSSAL RIFT FLOOR ${ev.floor} CLEARED`,
              title: `DESCENDING TO FLOOR ${ev.floor + 1}`,
              subtitle: `+${ev.rewardCr} CR · +${ev.rewardAlloy} Alloy${ev.bonusSkillPt ? ' · +1 SKILL PT' : ''}`,
              accentHex: '#A855F7', durationSec: 2.6,
            });
            onSaveV8Campaign(st?.v8Campaign);
          }
        }
      }
    }
  }

  return {
    handlers,
    audio: dopamineAudio,
    combatUi,
    resetForMatch: () => { announcedBossIds.clear(); combatUi.skipCinematic(); combatUi.clearPopups?.(); },
    update,
    destroy: () => { combatUi.destroy(); bossHud.destroy(); landmarks?.dispose(); },
  };
}
