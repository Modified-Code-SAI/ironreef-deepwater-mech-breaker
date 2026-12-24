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
      const basis = buildBasisFromEuler(lp.yaw || 0, lp.pitch || 0, lp.roll || 0);
      const rawPos = ev.muzzlePos || (ev.pos ? [ev.pos[0], ev.pos[1] + 2.4, ev.pos[2]] : null);
      const sp = toScene(rawPos);
      const dir = ev.aimDir || basis.forward;
      if (sp) {
        const rx = basis.right[0] * 0.22, ry = basis.right[1] * 0.22, rz = basis.right[2] * 0.22;
        const fwdOff = 0.55;
        const fx = sp[0] + dir[0] * fwdOff, fy = sp[1] + dir[1] * fwdOff, fz = sp[2] + dir[2] * fwdOff;
        weaponVfx.spawnCavitationCone([fx - rx, fy - ry, fz - rz], dir);
        weaponVfx.spawnCavitationCone([fx + rx, fy + ry, fz + rz], dir);
        weaponVfx.spawnShellCasing(sp, basis.right, basis.up);
        weaponVfx.spawnShellCasing([sp[0] + rx, sp[1] + 0.10, sp[2] + rz], basis.right, basis.up);
        weaponVfx.spawnShockwaveRing([sp[0] + dir[0] * 1.4, sp[1] + dir[1] * 1.4, sp[2] + dir[2] * 1.4], ev.type === 'torpedo' ? 1.55 : 0.72, 0xdbeafe, dir);
        if (ev.type === 'torpedo') {
          weaponVfx.spawnShockwaveRing([sp[0] + dir[0] * 3.6, sp[1] + dir[1] * 3.6, sp[2] + dir[2] * 3.6], 1.35, 0xfbbf24, dir);
          weaponVfx.spawnShockwaveRing([sp[0] + dir[0] * 5.8, sp[1] + dir[1] * 5.8, sp[2] + dir[2] * 5.8], 1.10, 0xe0f2fe, dir);
          weaponVfx.spawnSteamPlume([sp[0] + dir[0] * 1.8, sp[1] + dir[1] * 1.8, sp[2] + dir[2] * 1.8], dir, 8);
          for (let k = 1; k <= 4; k++) {
            const ang = k * 1.55;
            siltBubbles.emitBubbles([sp[0] + dir[0] * (k * 2.2) + Math.cos(ang) * 0.45, sp[1] + dir[1] * (k * 2.2) + Math.sin(ang) * 0.45, sp[2] + dir[2] * (k * 2.2)], 5, 0.38, 2.2, 0.92);
          }
        }
        siltBubbles.emitBubbles(sp, 6, 0.55, 3.8, 0.96);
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
    } else if (ev.kind === 'v13_arc_chain' && ev.from && ev.to) {
      const a = toScene(ev.from), b = toScene(ev.to);
      if (a && b) {
        weaponVfx.spawnArcLightning?.([a[0], a[1] + 1.4, a[2]], [b[0], b[1] + 1.4, b[2]]);
        weaponVfx.spawnShockwaveRing([b[0], b[1] + 1.4, b[2]], 1.4, 0x38bdf8);
        siltBubbles.emitBubbles([b[0], b[1] + 1.4, b[2]], 8, 0.7, 3.6, 0.9);
      }
    } else if (ev.kind === 'v13_parry_nova' && ev.pos) {
      const np = toScene(ev.pos);
      if (np) {
        weaponVfx.spawnShockwaveRing([np[0], np[1] + 1.6, np[2]], 2.8, 0xfbbf24);
        weaponVfx.spawnSteamPlume([np[0], np[1] + 1.6, np[2]], [0, 0.6, 0], 14);
        siltBubbles.emitBubbles([np[0], np[1] + 1.6, np[2]], 18, 2.2, 5.0, 1.15);
      }
    } else if (ev.kind === 'breach_rip' && ev.attackerId === lp?.id && ev.pos) {
      const tp = toScene(ev.pos), bp = toScene(lp.pos);
      if (tp && bp) {
        const basis = buildBasisFromEuler(lp.yaw || 0, lp.pitch || 0, lp.roll || 0);
        const startPos = [bp[0] - basis.right[0] * 1.1 + basis.forward[0] * 0.6, bp[1] + 2.4, bp[2] - basis.right[2] * 1.1 + basis.forward[2] * 0.6];
        const endPos = [tp[0], tp[1] + 1.4, tp[2]];
        const dx = endPos[0] - startPos[0], dy = endPos[1] - startPos[1], dz = endPos[2] - startPos[2];
        const l = Math.max(0.001, Math.hypot(dx, dy, dz));
        weaponVfx.triggerHarpoonBurst(startPos, endPos, 0.58);
        weaponVfx.spawnShockwaveRing(endPos, 2.55, 0xfffbeb, [dx / l, dy / l, dz / l]);
        weaponVfx.spawnSteamPlume([bp[0] - basis.forward[0] * 1.4, bp[1] + 2.9, bp[2] - basis.forward[2] * 1.4], [-basis.forward[0], 0.45, -basis.forward[2]], 8);
        siltBubbles.emitBubbles(endPos, 14, 1.1, 4.5, 1.05);
      }
    } else if (ev.kind === 'footstep_seabed' && ev.playerId === lp?.id) {
      siltBubbles.emitSiltBurst(toScene(ev.pos), 10, 3.4, (ev.intensity || 0.8) * 1.25);
      layeredAudio?.playFootstep(ev.pos, ev.intensity || 0.8, ev.surface || 'sand');
    } else if (ev.kind === 'v14_dmg_number' && ev.pos) {
      layeredAudio?.playHitImpact?.(ev.isCrit ? 'crit' : (ev.isOrganic ? 'organic' : 'heavy'), ev.pos, ev.isCrit ? 0.95 : 0.78);
    } else if (ev.kind === 'v16_ore_mined' && ev.pos) {
      const sp = toScene(ev.pos);
      if (sp) {
        weaponVfx.spawnShockwaveRing(sp, 1.35, 0x38bdf8);
        siltBubbles.emitBubbles(sp, 14, 1.1, 4.2, 1.0);
      }
      layeredAudio?.playOreShatter?.(ev.pos, 0.9);
      persistFromMatch(st);
    } else if (ev.kind === 'v16_cave_discovered') {
      layeredAudio?.playMapPing?.();
      persistFromMatch(st);
    } else if ((ev.kind === 'dive_bell_banked' || ev.kind === 'extraction_complete') && (!ev.playerId || ev.playerId === lp?.id)) {
      const sp = toScene(ev.pos || lp?.pos);
      if (sp) {
        weaponVfx.spawnSteamPlume(sp, [0, 1, 0], 14);
        siltBubbles.emitBubbles(sp, 22, 2.2, 5.4, 1.25);
      }
      layeredAudio?.playDiveBellAscent?.(ev.pos || lp?.pos);
      const payout = Math.max(0, Math.round(Number(ev.bankedSalvage ?? ev.salvage ?? 0) || 0));
      if (payout > 0) onMissionReward?.({ salvage: payout });
      persistFromMatch(st);
    } else if (ev.kind === 'v16_hull_repaired' && ev.playerId === lp?.id) {
      const sp = toScene(ev.pos || lp?.pos);
      if (sp) siltBubbles.emitBubbles(sp, 10, 1.1, 3.4, 0.9);
      layeredAudio?.playHealChime?.(ev.pos || lp?.pos);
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
      const sp = toScene(ev.pos || lp?.pos);
      if (sp) siltBubbles.emitBubbles(sp, 12, 1.2, 3.8, 1.0);
      layeredAudio?.playHealChime?.(ev.pos || lp?.pos);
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
