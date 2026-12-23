// Ironreef v8.0 "Abyssal Odyssey" — Unified Runtime Bridge (<= 310 LOC).
// Wires Snell's Window, Silt & Bubbles, Living Ecosystem (Mantas/Whales/POIs/Cables),
// Riot 5-Tier Weapon VFX, Procedural Kinematics, 4-Layer Audio, Title Screen,
// Command Deck (Map/Journal/Hangar), and Diegetic Bathysphere HUD cleanly into main.mjs.

import { V8_STORY_MISSIONS, fastTravelToDiveBell, getActiveV8Guidance, setCustomMapWaypoint } from '../sim/v8_open_world_campaign.mjs';
import { resolvePlayerWeapons } from '../sim/v8_weapon_ballistics.mjs';
import { createDefaultV8SaveState, extractV8SaveFromMatchState, normalizeV8SaveState } from '../sim/v8_loadouts_and_save.mjs';
import { MECH_FRAMES } from '../sim/constants.mjs';
import { createSnellWindowSurface } from '../rendering/v8_snell_surface.mjs';
import { V8SiltAndBubbleSystem } from '../rendering/v8_silt_and_bubbles.mjs';
import { V8WeaponVFXSystem } from '../rendering/v8_weapon_vfx.mjs';
import { createV8LivingEcosystem } from '../world/v8_living_ecosystem.mjs';
import { createV8LayeredAudio } from '../audio/v8_layered_audio.mjs';
import { createV8TitleScreen } from '../ui/v8_title_screen.mjs';
import { createV8CommandDeck } from '../ui/v8_command_deck.mjs';
import { createV8DiegeticHud } from '../ui/v8_diegetic_hud.mjs';
import { applyV8MechKinematics, cacheV8KinematicsRig } from './v8_mech_kinematics.mjs';
import { dispatchV8SimEvents } from './v8_event_dispatch.mjs';

const V8_SAVE_KEY = 'ironreef_v8_odyssey_v1';

export function loadV8OdysseySave() {
  if (typeof localStorage === 'undefined') return createDefaultV8SaveState();
  try {
    const raw = localStorage.getItem(V8_SAVE_KEY);
    return raw ? normalizeV8SaveState(JSON.parse(raw)) : createDefaultV8SaveState();
  } catch (_) {
    return createDefaultV8SaveState();
  }
}

export function saveV8OdysseySave(save) {
  if (typeof localStorage === 'undefined' || !save) return;
  try { localStorage.setItem(V8_SAVE_KEY, JSON.stringify(save)); } catch (_) {}
}

export function createV8RuntimeBridge({
  scene, floatingOrigin, sharedUniforms, audioStudio, actorsGroup, assetLoader = null,
  getMatchState = () => null, getLocalPlayer = () => null, getUiScreen = () => 'TITLE',
  isInTitleMode = () => true, isPaused = () => false, cameraCtrl = null, getSelectedLivery = () => 'pelagic_standard',
  onContinueExpedition = () => {}, onNewCampaign = () => {}, onOpenLegacyScreen = () => {},
  onSelectFrame = () => {}, onSelectLivery = () => {}, onPauseForDeck = () => {}, onResumeFromDeck = () => {},
} = {}) {
  const saved = loadV8OdysseySave();
  let layeredAudio = null;
  let audioInitTried = false;
  let whaleTimer = 18.0;
  let bubbleTick = 0;
  const rigCache = new WeakMap();

  const snell = createSnellWindowSurface(scene, sharedUniforms);
  const siltBubbles = new V8SiltAndBubbleSystem(scene);
  const weaponVfx = new V8WeaponVFXSystem(scene);
  const ecosystem = createV8LivingEcosystem(scene, floatingOrigin, sharedUniforms, { seed: 1337, assetLoader });

  const mountEl = typeof document !== 'undefined' ? (document.getElementById('hud-safezone') || document.body) : null;
  const overlayRoot = typeof document !== 'undefined' ? document.body : null;
  const diegeticHud = createV8DiegeticHud({ mountEl });

  function ensureLayeredAudio() {
    if (audioInitTried || !audioStudio?.ctx) return;
    audioInitTried = true;
    layeredAudio = createV8LayeredAudio(
      audioStudio.ctx,
      audioStudio._wetLowpass || audioStudio.ctx.destination,
      audioStudio._masterGain || audioStudio.ctx.destination
    );
    layeredAudio.preloadAll().catch(() => {});
  }

  function persistFromMatch(st) {
    const ext = extractV8SaveFromMatchState(st);
    if (!ext) return;
    ext.equippedWeaponsByFrame = saved.equippedWeaponsByFrame;
    Object.assign(saved, ext);
    saveV8OdysseySave(saved);
  }

  const commandDeck = createV8CommandDeck({
    mountEl: overlayRoot,
    getSnapshot: () => {
      const st = getMatchState();
      const lp = getLocalPlayer();
      const frameId = lp?.frameId || 'breaker';
      return {
        v8Campaign: st?.v8Campaign || saved,
        player: lp,
        selectedFrameId: frameId,
        selectedLiveryId: getSelectedLivery() || 'pelagic_standard',
        equippedWeapons: saved.equippedWeaponsByFrame[frameId] || { primary: 'twin_autocannon', ordnance: 'acoustic_torpedo' },
        baseRatedDepthM: 150,
      };
    },
    onSelectLivery: (lid) => {
      onSelectLivery(lid);
      layeredAudio?.playMapPing();
    },
    onSelectFrame: (fid) => {
      onSelectFrame(fid);
      const lp = getLocalPlayer();
      if (lp && saved.equippedWeaponsByFrame[fid]) {
        lp.equippedPrimaryId = saved.equippedWeaponsByFrame[fid].primary;
        lp.equippedOrdnanceId = saved.equippedWeaponsByFrame[fid].ordnance;
      }
      layeredAudio?.playMapPing();
    },
    onEquipWeapon: (slot, weaponId) => {
      const lp = getLocalPlayer();
      const fid = lp?.frameId || 'breaker';
      if (!saved.equippedWeaponsByFrame[fid]) saved.equippedWeaponsByFrame[fid] = { primary: 'twin_autocannon', ordnance: 'acoustic_torpedo' };
      if (slot === 'primary') { saved.equippedWeaponsByFrame[fid].primary = weaponId; if (lp) lp.equippedPrimaryId = weaponId; }
      else if (slot === 'ordnance') { saved.equippedWeaponsByFrame[fid].ordnance = weaponId; if (lp) lp.equippedOrdnanceId = weaponId; }
      saveV8OdysseySave(saved);
      layeredAudio?.playMapPing();
    },
    onFastTravel: (bellId) => {
      const st = getMatchState(), lp = getLocalPlayer();
      if (st && lp && fastTravelToDiveBell(st, lp, bellId)) { layeredAudio?.playFastTravel(); persistFromMatch(st); }
    },
    onSetWaypoint: (wp) => {
      const st = getMatchState();
      if (st) { setCustomMapWaypoint(st, wp); layeredAudio?.playMapPing(); ecosystem.triggerAcousticGuide(); persistFromMatch(st); }
    },
    onPlayAudioLog: (voKey) => { audioStudio?.unlock?.(); audioStudio?.v5Player?.playVoiceOver?.(voKey); },
    onOpenLegacyScreen: (scr) => onOpenLegacyScreen(scr),
    onClose: () => { layeredAudio?.playDeckClose(); onResumeFromDeck(); },
    onTabAudio: () => layeredAudio?.playMapPing(),
  });

  const titleScreen = createV8TitleScreen({
    mountEl: overlayRoot,
    onContinue: () => { ensureLayeredAudio(); layeredAudio?.playDeckOpen(); onContinueExpedition(saved); },
    onNewCampaign: () => {
      ensureLayeredAudio(); layeredAudio?.playDeckOpen();
      const fresh = createDefaultV8SaveState();
      Object.assign(saved, fresh); saveV8OdysseySave(saved); onNewCampaign(fresh);
    },
    onOpenHangar: () => { ensureLayeredAudio(); layeredAudio?.playDeckOpen(); commandDeck.open('hangar'); },
    onOpenMultiplayer: () => { ensureLayeredAudio(); layeredAudio?.playDeckOpen(); onOpenLegacyScreen('ONLINE'); },
    onOpenSettings: () => { ensureLayeredAudio(); layeredAudio?.playDeckOpen(); onOpenLegacyScreen('OPTIONS'); },
    onHover: () => layeredAudio?.playMapPing?.(),
  });

  // Hangar 360-deg click-and-drag mech yaw inspection (resets smoothly when switching away from Hangar)
  if (typeof window !== 'undefined') {
    let dragActive = false;
    let dragLastX = 0;
    window.addEventListener('pointerdown', (ev) => {
      if (!commandDeck.isOpen() || commandDeck.getTab() !== 'hangar') return;
      if (ev.target && ev.target.closest?.('.ir-v8-hangar-pane, .ir-v8-deck-top')) return;
      dragActive = true;
      dragLastX = ev.clientX || 0;
    });
    window.addEventListener('pointermove', (ev) => {
      if (!dragActive) return;
      const dx = (ev.clientX || 0) - dragLastX;
      dragLastX = ev.clientX || 0;
      globalThis.__ironreefHangarYawOffset = (Number(globalThis.__ironreefHangarYawOffset) || 0) + dx * 0.008;
    });
    window.addEventListener('pointerup', () => { dragActive = false; });
    window.addEventListener('keydown', (ev) => {
      if (ev.code === 'Escape' && commandDeck.isOpen()) {
        ev.preventDefault();
        ev.stopPropagation();
        commandDeck.close();
      }
    }, true);
  }

  function hideLegacyTitleDock(hide) {
    if (typeof document === 'undefined') return;
    const dock = document.querySelector('#ir-v3-dock, .ir-v3-dock');
    if (dock) { dock.style.opacity = hide ? '0' : ''; dock.style.visibility = hide ? 'hidden' : ''; }
    const blade = dock?.closest('.ir-blade, .ir-title-blade, [data-screen="TITLE"]');
    if (blade) blade.style.pointerEvents = hide ? 'none' : '';
    const legacyOverlays = document.querySelectorAll('#ir-v2-radio-strip, .ir-v2-radio-strip, .ir-v2-radio, #ir-v2-radio, #ir-v4-obj-pill, .ir-v4-obj-pill');
    for (let i = 0; i < legacyOverlays.length; i++) {
      legacyOverlays[i].style.display = 'none';
    }
  }

  function findLocalMechRoot() {
    if (!actorsGroup?.children) return null;
    const lp = getLocalPlayer();
    if (!lp) return null;
    return actorsGroup.children.find((c) => c?.userData?.entityId === lp.id || c?.name?.includes(lp.id)) || actorsGroup.children[0] || null;
  }

  function applySaveWeaponsToPlayer(lp) {
    if (!lp) return;
    const eq = saved.equippedWeaponsByFrame[lp.frameId] || saved.equippedWeaponsByFrame.breaker;
    if (eq) { lp.equippedPrimaryId = eq.primary; lp.equippedOrdnanceId = eq.ordnance; }
  }

  function update(dt, elapsedSec, frameEvents = []) {
    const inTitle = isInTitleMode(), scr = getUiScreen(), deckOpen = commandDeck.isOpen();
    const showV8Title = inTitle && scr === 'TITLE' && !deckOpen;
    titleScreen.setVisible(showV8Title);
    hideLegacyTitleDock(showV8Title || deckOpen);

    const st = getMatchState(), lp = getLocalPlayer();
    if (showV8Title) {
      const m = V8_STORY_MISSIONS[saved.activeMissionIndex] || V8_STORY_MISSIONS[0];
      const hasProg = saved.completedMissionIds.length > 0 || saved.activeStepIndex > 0;
      titleScreen.updateSummary({
        hasProgress: hasProg,
        missionLine: `${m.act} · ${m.title.toUpperCase()} · -${Math.round(lp?.depthM || 24)}M`,
        rankLine: hasProg
          ? `POIS ${saved.discoveredPoiIds.length}/13 · MISSIONS ${saved.completedMissionIds.length}/6`
          : `DRY-DOCK READY · MISSIONS 0/6`,
      });
    }

    const showHud = !inTitle && !isPaused() && !deckOpen;
    if (typeof document !== 'undefined') {
      const sz = document.getElementById('hud-safezone');
      if (sz) diegeticHud.ensureMountedIn?.(sz);
    }
    diegeticHud.setVisible(showHud);

    if (lp && showHud) {
      ensureLayeredAudio();
    }
    if (lp) {
      sharedUniforms?.uPlayerWorldPos?.value?.set(lp.pos[0], lp.pos[1], lp.pos[2]);
      snell.update(lp.pos, floatingOrigin);
      const guidance = st?.v8Campaign ? getActiveV8Guidance(st, lp) : null;
      ecosystem.update(lp.pos, guidance?.worldPos || null, dt, elapsedSec, { showcaseMode: inTitle || deckOpen });

      const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
      if (lp.tether?.active && lp.tether.anchorPos) {
        weaponVfx.updateCatenaryHarpoon(
          [lp.pos[0] - ox, lp.pos[1] + 2.2 - oy, lp.pos[2] - oz],
          [lp.tether.anchorPos[0] - ox, lp.tether.anchorPos[1] - oy, lp.tether.anchorPos[2] - oz],
          true, elapsedSec
        );
      } else {
        weaponVfx.updateCatenaryHarpoon(null, null);
      }

      if ((bubbleTick += dt) > 0.14) {
        bubbleTick = 0;
        siltBubbles.emitBubbles([lp.pos[0] - ox, lp.pos[1] + 3.0 - oy, lp.pos[2] - oz], 2, 0.7, 2.8, 0.75);
      }
      if (!inTitle && (whaleTimer -= dt) <= 0) {
        whaleTimer = 34 + Math.random() * 20;
        layeredAudio?.playWhaleCall([lp.pos[0] + 120, lp.pos[1] - 12, lp.pos[2] - 120]);
      }

      const mechRoot = findLocalMechRoot();
      if (mechRoot) {
        let rig = rigCache.get(mechRoot);
        if (!rig) { rig = cacheV8KinematicsRig(mechRoot); rigCache.set(mechRoot, rig); }
        applyV8MechKinematics(rig, mechRoot, lp, dt, { showcaseMode: inTitle || deckOpen });
      }
      if (!deckOpen && !inTitle) {
        globalThis.__ironreefHangarYawOffset = 0;
      }
      if (showHud) {
        diegeticHud.update({ guidance, player: lp, weaponLabel: resolvePlayerWeapons(lp).primary.label, showObjective: true });
      }
    }

    dispatchV8SimEvents({
      events: frameEvents, lp, st, floatingOrigin, weaponVfx, siltBubbles, ecosystem,
      diegeticHud, audioStudio, layeredAudio, cameraCtrl, findLocalMechRoot, rigCache, persistFromMatch,
    });
    weaponVfx.update(dt, elapsedSec);
    siltBubbles.update(dt, elapsedSec);
  }

  const api = {
    update, saved, ensureLayeredAudio, applySaveWeaponsToPlayer, persistFromMatch,
    toggleCommandDeck: (tab = 'map') => {
      ensureLayeredAudio();
      const willOpen = !(commandDeck.isOpen() && commandDeck.getTab() === tab);
      commandDeck.toggle(tab);
      if (willOpen) { layeredAudio?.playDeckOpen(); onPauseForDeck(); }
      else { layeredAudio?.playDeckClose(); onResumeFromDeck(); }
    },
    isCommandDeckOpen: () => commandDeck.isOpen(),
    openCommandDeck: (tab = 'map') => { ensureLayeredAudio(); commandDeck.open(tab); layeredAudio?.playDeckOpen(); onPauseForDeck(); },
    closeCommandDeck: () => commandDeck.close(),
    triggerAcousticGuide: () => ecosystem.triggerAcousticGuide(),
    getStats: () => ({
      snellVisible: snell.mesh.visible, deckOpen: commandDeck.isOpen(), deckTab: commandDeck.getTab(),
      layeredAudioLoaded: layeredAudio?.loadedCount?.() || 0,
      savedMissionsDone: saved.completedMissionIds.length, savedPoisFound: saved.discoveredPoiIds.length,
      vistaHydrated: ecosystem.isVistaHydrated?.() ?? false,
      hydratedVistaCount: ecosystem.getHydratedVistaCount?.() ?? 0,
    }),
  };
  if (typeof window !== 'undefined') window.__ironreefV8 = api;
  return api;
}
