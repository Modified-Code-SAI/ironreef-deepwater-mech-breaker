// Ironreef v8.0 "Abyssal Odyssey" — Unified Runtime Bridge (<= 350 LOC).
import { V8_STORY_MISSIONS, V8_WORLD_POIS, fastTravelToDiveBell, getActiveV8Guidance, setCustomMapWaypoint } from '../sim/v8_open_world_campaign.mjs';
import { V13_ALL_POIS, fastTravelV13DiveBell } from '../sim/v13_sovereign_campaign.mjs';
import { resolvePlayerWeapons } from '../sim/v8_weapon_ballistics.mjs';
import { createDefaultV8SaveState, extractV8SaveFromMatchState, normalizeV8SaveState } from '../sim/v8_loadouts_and_save.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { LEGACY_V8_SAVE_KEY, loadLegacyV8IfPresent, loadUnifiedSlot, saveUnifiedSlot } from '../sim/v10_save_manager.mjs';
import { purchaseHardSink } from '../sim/v10_economy_and_endgame.mjs';
import { createSnellWindowSurface } from '../rendering/v8_snell_surface.mjs';
import { V8SiltAndBubbleSystem } from '../rendering/v8_silt_and_bubbles.mjs';
import { V8WeaponVFXSystem } from '../rendering/v8_weapon_vfx.mjs';
import { createV8LivingEcosystem } from '../world/v8_living_ecosystem.mjs';
import { createV8LayeredAudio } from '../audio/v8_layered_audio.mjs';
import { createV8TitleScreen } from '../ui/v8_title_screen.mjs';
import { createV8CommandDeck } from '../ui/v8_command_deck.mjs';
import { createV8DiegeticHud } from '../ui/v8_diegetic_hud.mjs';
import { createV10AccessibilityOverlays } from '../ui/v10_focus_and_gamepad_nav.mjs';
import { applyV8MechKinematics, cacheV8KinematicsRig } from './v8_mech_kinematics.mjs';
import { dispatchV8SimEvents } from './v8_event_dispatch.mjs';
import { createV12RuntimeController } from './v12_runtime_controller.mjs';
import { createV16ExplorerRuntime } from './v16_explorer_runtime.mjs';

function clearLegacyV8Keys(storage) {
  try { storage?.removeItem?.(LEGACY_V8_SAVE_KEY); storage?.removeItem?.(`${LEGACY_V8_SAVE_KEY}.bak`); } catch (_) {}
}
export function loadV8OdysseySave(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return createDefaultV8SaveState();
  try {
    const legacy = loadLegacyV8IfPresent(storage), unified = loadUnifiedSlot(storage, 1);
    const resolved = unified.data?.v8Campaign ? normalizeV8SaveState(unified.data.v8Campaign) : createDefaultV8SaveState();
    if (legacy) { saveUnifiedSlot(storage, 1, unified.data || {}, resolved); clearLegacyV8Keys(storage); }
    return resolved;
  } catch (_) { return createDefaultV8SaveState(); }
}
export function saveV8OdysseySave(save, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage || !save) return;
  try { saveUnifiedSlot(storage, 1, loadUnifiedSlot(storage, 1).data || {}, normalizeV8SaveState(save)); } catch (_) {}
}

export function createV8RuntimeBridge({
  scene, floatingOrigin, sharedUniforms, audioStudio, actorsGroup, assetLoader = null,
  getMatchState = () => null, getLocalPlayer = () => null, getUiScreen = () => 'TITLE',
  isInTitleMode = () => true, isPaused = () => false, cameraCtrl = null, getSelectedLivery = () => 'pelagic_standard',
  getMissionGuidance = () => true, getProfileSnapshot = () => null,
  onContinueExpedition = () => {}, onNewCampaign = () => {}, onOpenLegacyScreen = () => {},
  onSelectFrame = () => {}, onSelectLivery = () => {}, onPauseForDeck = () => {}, onResumeFromDeck = () => {},
  onMissionReward = () => {}, onStartOperation = () => {}, onStartTraining = () => {}, getKeybinds = () => null, onSaveV8Campaign = null,
} = {}) {
  const saved = loadV8OdysseySave();
  const commitV8Save = (s) => (typeof onSaveV8Campaign === 'function' ? onSaveV8Campaign(s) : saveV8OdysseySave(s));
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
  const a11yOverlays = createV10AccessibilityOverlays({ mountEl: overlayRoot });

  let lastHideDockState = null;
  let lastPausedDuckState = null;
  let checkpointTimer = 0;
  let cachedSafezoneEl = null;

  function ensureLayeredAudio() {
    if (audioInitTried || !audioStudio?.ctx) return;
    audioInitTried = true;
  const wetDest = audioStudio.submix?.wetExterior || audioStudio._wetLowpass || audioStudio.ctx.destination;
  const dryDest = audioStudio.submix?.dryCockpit || audioStudio.ctx.destination;
  layeredAudio = createV8LayeredAudio(audioStudio.ctx, wetDest, dryDest, { uiBus: audioStudio.submix?.uiBus || dryDest, voiceBudget: audioStudio.voiceBudget || null });
    audioStudio.v8Layered = layeredAudio;
    audioStudio.setSeabedSampler?.(sampleSeabedHeight, 1337);
    layeredAudio.preloadAll().catch(() => {});
  }

  function persistFromMatch(st) {
    const ext = extractV8SaveFromMatchState(st, saved);
    if (!ext) return;
    ext.equippedWeaponsByFrame = saved.equippedWeaponsByFrame;
    Object.assign(saved, ext);
    commitV8Save(saved);
  }

  const v12Ctrl = createV12RuntimeController({
    scene, floatingOrigin, cameraCtrl, audioStudio, assetLoader, getMatchState, getLocalPlayer, getProfileSnapshot,
    onPersistProfile: (patch) => onMissionReward({ sinkUpdated: true, salvageBank: patch.salvageBank ?? null, sinkInventory: patch.sinkInventory ?? null, upgrades: patch.upgrades, v12Patch: patch }),
    onSaveV8Campaign: (v8) => { const st = getMatchState(); if (st) persistFromMatch(st); else commitV8Save(v8 || saved); },
    onShowUpgradeEffect: () => { if (commandDeck.isOpen() && commandDeck.getTab() === 'hangar') globalThis.__ironreefHangarZoomPulse = 1.0; const lp = getLocalPlayer(); if (!lp) return; const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0; siltBubbles.emitBubbles([lp.pos[0] - ox, lp.pos[1] + 2.4 - oy, lp.pos[2] - oz], 18, 1.5, 4.8, 1.15); siltBubbles.emitBubbles([lp.pos[0] - ox, lp.pos[1] + 3.1 - oy, lp.pos[2] - oz], 12, 1.1, 3.6, 0.85); },
    openDeckTab: (tab) => { ensureLayeredAudio(); commandDeck.open(tab); layeredAudio?.playDeckOpen(); onPauseForDeck(); v12Ctrl.onDeckOpened(tab); },
  });
  const v16Explorer = createV16ExplorerRuntime({
    overlayRoot, audioStudio, getLayeredAudio: () => layeredAudio, v12Ctrl, cameraCtrl,
    getMatchState, getLocalPlayer, getProfileSnapshot, getSavedV8: () => saved,
    onPersistProfile: (patch) => onMissionReward({ sinkUpdated: true, salvageBank: patch.salvageBank ?? null, sinkInventory: patch.sinkInventory ?? null, upgrades: patch.upgrades, v12Patch: patch }),
    onPersistMatch: persistFromMatch,
    onSaveV8Campaign: (v8) => { const st = getMatchState(); if (st) persistFromMatch(st); else commitV8Save(v8 || saved); },
  });
  const commandDeck = createV8CommandDeck({
    mountEl: overlayRoot, v12Handlers: { ...v12Ctrl.handlers, ...v16Explorer.handlers },
    getSnapshot: () => {
      const st = getMatchState(), lp = getLocalPlayer(), rawProf = getProfileSnapshot() || {};
      const prof = { ...rawProf, frameMasteryXp: v12Ctrl.getMasteryXp?.() || rawProf.frameMasteryXp };
      const fid = lp?.frameId || prof.selectedFrameId || 'breaker';
      return {
        v8Campaign: { ...(st?.v8Campaign || saved), salvage: prof.salvageBank ?? 0, codexUnlocked: prof.unlockedCodex || [], careerStats: prof.careerStats || {} },
        profile: prof, player: lp, selectedFrameId: fid, selectedLiveryId: getSelectedLivery() || prof.selectedLiveryId || 'pelagic_standard',
        equippedWeapons: saved.equippedWeaponsByFrame[fid] || { primary: 'twin_autocannon', ordnance: 'acoustic_torpedo' }, baseRatedDepthM: 350,
        v16Ores: st?.v16Inventory || saved.v16Inventory || {},
        caves: (st?.v16Caves || []).map((c) => ({ pos: c.entrancePos, label: c.name.toUpperCase() })),
        mineralNodes: (st?.v16Mining?.nodes || []).filter((n) => n.alive).map((n) => ({ pos: n.pos, kind: n.oreId })),
        enemies: [...(st?.enemies || []), ...(st?.v16Fauna || []).filter((f) => f.alive).map((f) => ({ alive: true, pos: f.pos, isElite: true, archetype: f.speciesId }))],
        ...v12Ctrl.getSnapshotExtras(),
      };
    },
    onSelectLivery: (lid) => { onSelectLivery(lid); layeredAudio?.playMapPing(); },
    onSelectFrame: (fid) => {
      onSelectFrame(fid); const lp = getLocalPlayer();
      if (lp && saved.equippedWeaponsByFrame[fid]) { lp.equippedPrimaryId = saved.equippedWeaponsByFrame[fid].primary; lp.equippedOrdnanceId = saved.equippedWeaponsByFrame[fid].ordnance; }
      layeredAudio?.playMapPing();
    },
    onEquipWeapon: (slot, wid) => {
      const lp = getLocalPlayer(), fid = lp?.frameId || 'breaker';
      saved.equippedWeaponsByFrame[fid] ||= { primary: 'twin_autocannon', ordnance: 'acoustic_torpedo' };
      saved.equippedWeaponsByFrame[fid][slot] = wid;
      if (lp) lp[slot === 'primary' ? 'equippedPrimaryId' : 'equippedOrdnanceId'] = wid;
      commitV8Save(saved); layeredAudio?.playMapPing();
    },
    onFastTravel: (bellId) => { const st = getMatchState(), lp = getLocalPlayer(); if (st && lp && (fastTravelToDiveBell(st, lp, bellId) || fastTravelV13DiveBell(st, lp, bellId))) { layeredAudio?.playFastTravel(); persistFromMatch(st); } },
    onSetWaypoint: (wp) => { const st = getMatchState(); if (st) { setCustomMapWaypoint(st, wp); layeredAudio?.playMapPing(); ecosystem.triggerAcousticGuide(); persistFromMatch(st); } },
    onPlayAudioLog: (voKey, meta = {}) => { audioStudio?.unlock?.(); audioStudio?.v5Player?.playVoiceOver?.(voKey, meta); },
    onOpenLegacyScreen, onStartOperation, onStartTraining,
    onPurchaseSink: (sinkId) => {
      const prof = getProfileSnapshot(); if (!prof) return;
      const res = purchaseHardSink(prof, sinkId); if (!res.ok) return;
      const st = getMatchState(), lp = getLocalPlayer();
      if (st) st.sinkInventory = { ...res.sinkInventory }; if (lp) Object.assign(lp, res.sinkInventory);
      onMissionReward({ salvage: 0, sinkUpdated: true, salvageBank: res.salvageBank, sinkInventory: res.sinkInventory }); layeredAudio?.playMapPing?.();
    },
    onUpgradeSuit: () => v16Explorer.onUpgradeSuit(),
    onSetWorldTier: (wt) => { const st = getMatchState(); if (st) { st.worldTier = Math.max(1, Math.min(4, wt)); saved.worldTier = st.worldTier; persistFromMatch(st); } layeredAudio?.playMapPing?.(); },
    onClose: () => { layeredAudio?.playDeckClose(); onResumeFromDeck(); },
    onTabAudio: () => layeredAudio?.playMapPing(),
  });

  const titleScreen = createV8TitleScreen({
    mountEl: overlayRoot,
    onContinue: () => { ensureLayeredAudio(); layeredAudio?.playDeckOpen(); onContinueExpedition(saved); },
    onNewCampaign: () => { ensureLayeredAudio(); layeredAudio?.playDeckOpen(); const fresh = createDefaultV8SaveState(); Object.assign(saved, fresh); commitV8Save(saved); onNewCampaign(fresh); },
    onOpenHangar: () => { audioStudio?.unlock?.(); ensureLayeredAudio(); layeredAudio?.playDeckOpen(); commandDeck.open('hangar'); v12Ctrl.onDeckOpened('hangar'); },
    onOpenMultiplayer: () => { ensureLayeredAudio(); layeredAudio?.playDeckOpen(); onOpenLegacyScreen('ONLINE'); },
    onOpenSettings: () => { ensureLayeredAudio(); layeredAudio?.playDeckOpen(); onOpenLegacyScreen('OPTIONS'); },
    onHover: () => layeredAudio?.playMapPing?.(),
  });

  let dragActive = false, dragLastX = 0;
  const onPtrDown = (ev) => { if (!commandDeck.isOpen() || commandDeck.getTab() !== 'hangar' || ev.target?.closest?.('.ir-v8-hangar-pane, .ir-v8-deck-top')) return; dragActive = true; dragLastX = ev.clientX || 0; };
  const onPtrMove = (ev) => { if (!dragActive) return; const dx = (ev.clientX || 0) - dragLastX; dragLastX = ev.clientX || 0; globalThis.__ironreefHangarYawOffset = (Number(globalThis.__ironreefHangarYawOffset) || 0) + dx * 0.008; };
  const onPtrUp = () => { dragActive = false; };
  const onEscKey = (ev) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (ev.code === 'Escape' && commandDeck.isOpen()) { ev.preventDefault(); ev.stopPropagation(); commandDeck.close(); }
    else if (ev.code === 'KeyU' && !ev.repeat && !isInTitleMode() && !v16Explorer.isCinematicFreezeActive() && !getLocalPlayer()?.tether?.active) { ev.preventDefault(); api.toggleCommandDeck('skills'); }
  };
  if (typeof window !== 'undefined') { window.addEventListener('pointerdown', onPtrDown); window.addEventListener('pointermove', onPtrMove); window.addEventListener('pointerup', onPtrUp); window.addEventListener('keydown', onEscKey, true); }

  function hideLegacyTitleDock(hide) {
    if (typeof document === 'undefined' || lastHideDockState === hide) return;
    lastHideDockState = hide;
    const dock = document.querySelector('#ir-v3-dock, .ir-v3-dock');
    if (dock) { dock.style.opacity = hide ? '0' : ''; dock.style.visibility = hide ? 'hidden' : ''; }
    const blade = dock?.closest('.ir-blade, .ir-title-blade, [data-screen="TITLE"]');
    if (blade) blade.style.pointerEvents = hide ? 'none' : '';
    const legacyOverlays = document.querySelectorAll('#ir-v2-radio-strip, .ir-v2-radio-strip, .ir-v2-radio, #ir-v2-radio, #ir-v4-obj-pill, .ir-v4-obj-pill');
    for (let i = 0; i < legacyOverlays.length; i++) {
      legacyOverlays[i].style.display = 'none';
    }
  }

  let cachedKbRef = null, cachedKeyLabels = null;
  function getCachedKeyLabels() {
    const kb = getKeybinds?.();
    if (!kb) return null;
    if (kb === cachedKbRef && cachedKeyLabels) return cachedKeyLabels;
    cachedKbRef = kb;
    const fmt = (c, fb) => (c ? String(c).replace(/^Key|^Digit/, '') : fb);
    cachedKeyLabels = { map: fmt(kb.openMap, 'M'), journal: fmt(kb.openJournal, 'J'), vent: fmt(kb.steamVent, 'R'), anchor: fmt(kb.anchorBrace, 'C') };
    return cachedKeyLabels;
  }

  let cachedMechRoot = null, cachedMechId = '';
  function findLocalMechRoot() {
    if (!actorsGroup?.children) return null;
    const lp = getLocalPlayer();
    if (!lp) return null;
    if (cachedMechRoot && cachedMechId === lp.id && cachedMechRoot.parent === actorsGroup) return cachedMechRoot;
    cachedMechId = lp.id;
    cachedMechRoot = actorsGroup.children.find((c) => c?.userData?.entityId === lp.id || c?.name?.includes(lp.id)) || actorsGroup.children[0] || null;
    return cachedMechRoot;
  }

  function applySaveWeaponsToPlayer(lp) {
    if (!lp) return;
    const eq = saved.equippedWeaponsByFrame[lp.frameId] || saved.equippedWeaponsByFrame.breaker;
    if (eq) { lp.equippedPrimaryId = eq.primary; lp.equippedOrdnanceId = eq.ordnance; }
  }

  let kinematicsSyncedThisFrame = false;
  function syncPreVisualKinematics(dt) {
    const lp = getLocalPlayer();
    if (!lp) return;
    const mechRoot = findLocalMechRoot();
    if (!mechRoot) return;
    let rig = rigCache.get(mechRoot);
    if (!rig) { rig = cacheV8KinematicsRig(mechRoot); rigCache.set(mechRoot, rig); }
    applyV8MechKinematics(rig, mechRoot, lp, dt, { showcaseMode: isInTitleMode() || commandDeck.isOpen() });
    kinematicsSyncedThisFrame = true;
  }

  function update(dt, elapsedSec, frameEvents = []) {
    const inTitle = isInTitleMode(), scr = getUiScreen(), deckOpen = commandDeck.isOpen();
    const cinematicFrozen = v16Explorer.isCinematicFreezeActive();
    const showV8Title = inTitle && scr === 'TITLE' && !deckOpen && !cinematicFrozen;
    titleScreen.setVisible(showV8Title);
    hideLegacyTitleDock(showV8Title || deckOpen || cinematicFrozen);

    const st = getMatchState(), lp = getLocalPlayer();
    if (showV8Title) {
      const m = V8_STORY_MISSIONS[saved.activeMissionIndex] || V8_STORY_MISSIONS[0];
      const hasProg = saved.completedMissionIds.length > 0 || saved.activeStepIndex > 0;
      const extras = v12Ctrl.getSnapshotExtras();
      const totalDoneCh = (saved.completedMissionIds?.length || 0) + (saved.v13Campaign?.completedExpansionIds?.length || 0);
      titleScreen.updateSummary({
        hasProgress: hasProg,
        missionLine: `${m.act} · ${m.title.toUpperCase()} · LV ${extras.pilotLevel}`,
        rankLine: `${extras.pilotTitle} · POIS ${saved.discoveredPoiIds.length}/${V13_ALL_POIS.length} · ${extras.unclaimedRewards > 0 ? `${extras.unclaimedRewards} ${extras.unclaimedRewards === 1 ? 'REWARD' : 'REWARDS'}` : `CH ${totalDoneCh}/18`}`,
      });
    }

    const showHud = !inTitle && !isPaused() && !deckOpen && !cinematicFrozen;
    const duckNow = Boolean(isPaused() || deckOpen || cinematicFrozen);
    if (lastPausedDuckState !== duckNow) { lastPausedDuckState = duckNow; audioStudio?.setPausedDuck?.(duckNow); }
    if (typeof document !== 'undefined' && !cachedSafezoneEl) {
      cachedSafezoneEl = document.getElementById('hud-safezone');
      if (cachedSafezoneEl) diegeticHud.ensureMountedIn?.(cachedSafezoneEl);
    }
    diegeticHud.setVisible(showHud);

    if (lp && showHud) {
      ensureLayeredAudio();
      if (st?.v8Campaign?.active && (checkpointTimer += dt) >= 20.0) {
        checkpointTimer = 0;
        persistFromMatch(st);
      }
    }
    if (lp) {
      sharedUniforms?.uPlayerWorldPos?.value?.set(lp.pos[0], lp.pos[1], lp.pos[2]);
      snell.update(lp.pos, floatingOrigin);
      const guidance = st?.v8Campaign ? getActiveV8Guidance(st, lp) : null;
      ecosystem.update(lp.pos, guidance?.worldPos || null, dt, elapsedSec, { showcaseMode: inTitle || deckOpen });

      const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
      const tEnd = lp.tether?.active ? (lp.tether.anchorPos || st?.enemies?.find((e) => e?.alive && e.id === lp.tether.targetId)?.pos) : st?.projectiles?.find((pr) => pr?.type === 'harpoon' && pr.ownerId === lp.id)?.pos;
      if (tEnd) {
        weaponVfx.updateCatenaryHarpoon([lp.pos[0] - ox, lp.pos[1] + 2.3 - oy, lp.pos[2] - oz], [tEnd[0] - ox, tEnd[1] + 1.1 - oy, tEnd[2] - oz], true, elapsedSec);
      } else if (!(weaponVfx.harpoonBurstRem > 0)) {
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

      if (!kinematicsSyncedThisFrame) syncPreVisualKinematics(dt);
      kinematicsSyncedThisFrame = false;
      if (!deckOpen && !inTitle) globalThis.__ironreefHangarYawOffset = 0;
      const wp12 = v12Ctrl.update({ dt, elapsedSec, events: frameEvents, inTitleMode: inTitle, isPaused: isPaused(), deckOpen, hangarInspect: deckOpen && commandDeck.getTab() === 'hangar', cinematicFrozen, showGuidance: Boolean(getMissionGuidance()), highVisibility: false, camera: cameraCtrl?.camera || scene?.userData?.activeCamera || null });
      if (showHud) {
        diegeticHud.update({ guidance: wp12 || guidance, sideObjective: v16Explorer.getActiveSideObjective(st), player: lp, weaponLabel: resolvePlayerWeapons(lp).primary.label, showObjective: Boolean(getMissionGuidance()), keyLabels: getCachedKeyLabels(), salvageBank: getProfileSnapshot()?.salvageBank ?? 0, riftState: st?.v14Events || null });
      }
    }

    v16Explorer.update(dt, frameEvents);
    dispatchV8SimEvents({
      events: frameEvents, lp, st, floatingOrigin, weaponVfx, siltBubbles, ecosystem,
      diegeticHud, audioStudio, layeredAudio, cameraCtrl, findLocalMechRoot, rigCache, persistFromMatch, onMissionReward,
    });
    weaponVfx.group.visible = !deckOpen; siltBubbles.group.visible = !deckOpen || commandDeck.getTab() === 'hangar'; weaponVfx.update(dt, elapsedSec); siltBubbles.update(dt, elapsedSec);
  }

  const api = {
    update, syncPreVisualKinematics, syncPostVisualKinematics: syncPreVisualKinematics, saved, ensureLayeredAudio, applySaveWeaponsToPlayer, persistFromMatch,
    onOriginShift: (dx, dy, dz) => { siltBubbles.onOriginShift?.(dx, dy, dz); weaponVfx.onOriginShift?.(dx, dy, dz); },
    resetVisuals: () => { siltBubbles.reset?.(); weaponVfx.reset?.(); v12Ctrl.resetForMatch?.(); },
    toggleCommandDeck: (tab = 'map') => {
      ensureLayeredAudio();
      commandDeck.toggle(tab);
      if (commandDeck.isOpen()) { layeredAudio?.playDeckOpen(); onPauseForDeck(); v12Ctrl.onDeckOpened(commandDeck.getTab()); }
    },
    isCommandDeckOpen: () => commandDeck.isOpen(), getCommandDeckTab: () => commandDeck.getTab(),
    isHangarPreviewOpen: () => Boolean(commandDeck.isOpen() && commandDeck.getTab() === 'hangar'),
    isCinematicFreezeActive: () => v16Explorer.isCinematicFreezeActive(),
    playPrologue: (cb) => v16Explorer.playPrologue(cb),
    skipCinematic: () => v16Explorer.skipAllCinematics(),
    openCommandDeck: (tab = 'map') => { ensureLayeredAudio(); commandDeck.open(tab); layeredAudio?.playDeckOpen(); onPauseForDeck(); v12Ctrl.onDeckOpened(commandDeck.getTab()); },
    closeCommandDeck: () => commandDeck.close(),
    v12Ctrl,
    triggerAcousticGuide: () => ecosystem.triggerAcousticGuide(),
    setA11ySettings: ({ subtitles = true, subtitleScale = 1.0, soundRadar = false } = {}) => {
      a11yOverlays.setSubtitlesEnabled?.(subtitles !== false);
      a11yOverlays.setSubtitleStyle?.({ scale: subtitleScale });
      a11yOverlays.setSoundRadarEnabled?.(Boolean(soundRadar));
    },
    destroy: () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', onPtrDown);
        window.removeEventListener('pointermove', onPtrMove);
        window.removeEventListener('pointerup', onPtrUp);
        window.removeEventListener('keydown', onEscKey, true);
      }
      v16Explorer.destroy();
      v12Ctrl.destroy();
      snell.dispose?.(); siltBubbles.dispose?.(); weaponVfx.dispose?.(); ecosystem.dispose?.();
      commandDeck.destroy?.(); titleScreen.destroy?.(); diegeticHud.destroy?.(); a11yOverlays.destroy?.();
    },
    getStats: () => ({
      snellVisible: snell.mesh.visible, deckOpen: commandDeck.isOpen(), deckTab: commandDeck.getTab(),
      layeredAudioLoaded: layeredAudio?.loadedCount?.() || 0,
      savedMissionsDone: saved.completedMissionIds.length, savedPoisFound: saved.discoveredPoiIds.length,
      vistaHydrated: ecosystem.isVistaHydrated?.() ?? false, hydratedVistaCount: ecosystem.getHydratedVistaCount?.() ?? 0,
      sonarTrail: v12Ctrl.getSonarTrailState?.() || null,
    }),
  };
  if (typeof window !== 'undefined') window.__ironreefV8 = api;
  return api;
}
