// Ironreef v8.0: Event Dispatcher for Weapon VFX, Silt/Bubbles, Kinematics, 4-Layer Audio & Story Comms.
// Extracted from v8_runtime_bridge.mjs to keep every v8 module strictly <= 350 LOC.

import { buildBasisFromEuler } from '../sim/physics.mjs';
import { triggerV8RecoilImpulse } from './v8_mech_kinematics.mjs';

export function dispatchV8SimEvents({
  events,
  lp,
  st,
  floatingOrigin,
  weaponVfx,
  siltBubbles,
  ecosystem,
  diegeticHud,
  audioStudio,
  layeredAudio,
  cameraCtrl = null,
  findLocalMechRoot,
  rigCache,
  persistFromMatch,
  onMissionReward = null,
}) {
  if (!Array.isArray(events) || events.length === 0) return;
  const ox = floatingOrigin?.originX || 0;
  const oy = floatingOrigin?.originY || 0;
  const oz = floatingOrigin?.originZ || 0;
  const toScene = (wp) => (wp ? [wp[0] - ox, wp[1] - oy, wp[2] - oz] : null);
  const canyonFactor = lp ? Math.min(1, Math.max(0, (lp.depthM - 45) / 260)) : 0.25;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev) continue;
    if (ev.kind === 'projectile_fire' && ev.ownerId === lp?.id) {
      const sp = toScene(ev.muzzlePos || ev.pos);
      const dir = ev.aimDir || [0, 0, -1];
      if (sp) {
        weaponVfx.spawnCavitationCone(sp, dir);
        const basis = buildBasisFromEuler(lp.yaw || 0, lp.pitch || 0, lp.roll || 0);
        weaponVfx.spawnShellCasing(sp, basis.right, basis.up);
        siltBubbles.emitBubbles(sp, 4, 0.45, 3.2, 0.85);
      }
      layeredAudio?.play4LayerWeaponShot(ev.type, ev.pos, canyonFactor);
      const localMesh = findLocalMechRoot();
      if (localMesh) {
        const rig = rigCache.get(localMesh);
        if (rig) {
          triggerV8RecoilImpulse(rig, ev.type === 'plasma_lance' ? 1.45 : ev.type === 'torpedo' ? 1.85 : 0.90);
        }
      }
      // 3Cs directional weapon recoil punch matched to weapon class
      const kickPitch = ev.type === 'torpedo' ? 0.032 : ev.type === 'plasma_lance' ? 0.022 : ev.type === 'rail_flechette' ? 0.026 : 0.011;
      cameraCtrl?.addRecoilKick?.(kickPitch, (Math.random() - 0.5) * kickPitch * 0.45);
      if (ev.type === 'torpedo' || ev.type === 'plasma_lance') cameraCtrl?.addFovPunch?.(1.8);
    } else if (ev.kind === 'footstep_seabed' && ev.playerId === lp?.id) {
      siltBubbles.emitSiltBurst(toScene(ev.pos), 6, 2.8, ev.intensity || 0.8);
      layeredAudio?.playFootstep(ev.pos, ev.intensity || 0.8);
    } else if (ev.kind === 'hydro_launch' && ev.playerId === lp?.id) {
      siltBubbles.emitSiltBurst(toScene(ev.pos), 12, 4.8, 1.35);
      siltBubbles.emitBubbles(toScene(ev.pos), 16, 1.6, 5.2, 1.25);
      layeredAudio?.playHydroLaunch(ev.pos);
    } else if (ev.kind === 'steam_vent_flush' && ev.playerId === lp?.id) {
      const sp = toScene(ev.pos);
      if (sp) {
        const basis = buildBasisFromEuler(lp.yaw || 0, 0, 0);
        const lPos = [sp[0] - basis.right[0] * 1.65, sp[1] + 2.4, sp[2] - basis.right[2] * 1.65];
        const rPos = [sp[0] + basis.right[0] * 1.65, sp[1] + 2.4, sp[2] + basis.right[2] * 1.65];
        weaponVfx.spawnSteamPlume(lPos, [-basis.right[0], 0.45, -basis.right[2]], 12);
        weaponVfx.spawnSteamPlume(rPos, [basis.right[0], 0.45, basis.right[2]], 12);
        siltBubbles.emitBubbles(lPos, 11, 0.95, 4.8, 1.0);
        siltBubbles.emitBubbles(rPos, 11, 0.95, 4.8, 1.0);
      }
      cameraCtrl?.addFovPunch?.(1.2);
      layeredAudio?.playSteamVent(ev.pos);
    } else if (ev.kind === 'torpedo_ignite' && ev.pos) {
      const sp = toScene(ev.pos);
      if (sp) {
        weaponVfx.spawnSteamPlume(sp, [0, 0.15, 0], 6);
        weaponVfx.spawnShockwaveRing(sp, 1.85, 0xfbbf24);
      }
      cameraCtrl?.addFovPunch?.(1.5);
      layeredAudio?.playTorpedoIgnite(ev.pos);
    } else if (ev.kind === 'acoustic' && ev.event?.type === 'sonar_ping') {
      ecosystem.triggerAcousticGuide();
    } else if (ev.kind === 'v8_story_comms') {
      diegeticHud.showComms({
        speaker: ev.speaker,
        text: ev.text,
        portraitUrl: ev.portraitUrl,
        accentHex: ev.accentHex,
        durationSec: ev.durationSec || 5.8,
      });
      if (ev.voKey) {
        audioStudio?.unlock?.();
        audioStudio?.v5Player?.playVoiceOver?.(ev.voKey, { speaker: ev.speaker || '', text: ev.text || '' });
      }
    } else if (ev.kind === 'sink_inventory_sync' && ev.sinkInventory) {
      onMissionReward?.({ sinkUpdated: true, salvageBank: null, sinkInventory: ev.sinkInventory });
    } else if (ev.kind === 'repair_kit_used' && ev.playerId === lp?.id) {
      layeredAudio?.playFastTravel?.();
    } else if (ev.kind === 'v8_poi_discovered' || ev.kind === 'v8_mission_complete' || ev.kind === 'v8_bell_unlocked') {
      if (ev.kind === 'v8_mission_complete') {
        onMissionReward?.({ salvage: ev.rewardSalvage || 0, liveryId: ev.unlocks?.liveryId || null });
        layeredAudio?.playFastTravel?.();
      } else if (ev.kind === 'v8_poi_discovered') {
        onMissionReward?.({ salvage: ev.rewardSalvage || 0, codexId: ev.codexId || null });
        layeredAudio?.playMapPing?.();
      } else if (ev.kind === 'v8_bell_unlocked') {
        layeredAudio?.playDeckOpen?.();
      }
      persistFromMatch(st);
    }
  }
}
