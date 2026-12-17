// Ironreef: Actor/Vault/Projectile Visual Sync, Dynamic Underwater Swim Kinesthetics,
// Dorsal Thrusters, Complete Combat Juice Event Dispatch & HUD/Audio Integration.

import * as THREE from 'three';
import { ENEMY_ARCHETYPES, MECH_FRAMES } from '../sim/constants.mjs';
import { sampleOceanWorld, sampleSeabedHeight } from '../sim/world_gen.mjs';
import { buildBasisFromEuler } from '../sim/physics.mjs';
import { createMechContactShadow, triggerMechHitFlash } from '../rendering/ocean_vfx.mjs';

const _tmpScenePos = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();
const _tmpProj = new THREE.Vector3();
const _tmpTetherStart = new THREE.Vector3();
const _tmpTetherEnd = new THREE.Vector3();
const _tmpFxPos = new THREE.Vector3();

export function createVisualSync({
  camera,
  actorsGroup,
  projectilesGroup,
  vaultsGroup,
  floatingOrigin,
  sharedUniforms,
  vfx,
  audioStudio,
  netcode,
  assetLoader,
  cameraRig,
  fixedEngine,
  inputCtrl,
  getContext,
} = {}) {
  const playerVisuals = new Map();
  const enemyVisuals = new Map();
  const projectileVisuals = new Map();
  const vaultVisuals = new Map();
  const sessionClipsPlayed = new Set();

  let lastLockTargetId = null;
  let matchResultShown = false;
  let newlyUnlockedCodex = [];

  function resetMatchTracking() {
    lastLockTargetId = null;
    matchResultShown = false;
    newlyUnlockedCodex = [];
  }

  function clearVisualRegistries() {
    for (const [id, v] of playerVisuals.entries()) {
      actorsGroup.remove(v.root);
      if (v.shadow?.mesh) actorsGroup.remove(v.shadow.mesh);
      vfx.detachMechFloodlights(id);
      vfx.detachMechThrusters?.(id);
      vfx.detachOverdriveAura(id);
    }
    playerVisuals.clear();

    for (const [id, v] of enemyVisuals.entries()) {
      actorsGroup.remove(v.root);
      if (v.shadow?.mesh) actorsGroup.remove(v.shadow.mesh);
      vfx.detachOverdriveAura(id);
    }
    enemyVisuals.clear();

    for (const v of projectileVisuals.values()) {
      projectilesGroup.remove(v.root);
    }
    projectileVisuals.clear();

    for (const v of vaultVisuals.values()) {
      vaultsGroup.remove(v.root);
    }
    vaultVisuals.clear();
  }

  function ensurePlayerVisual(p) {
    const ctx = getContext();
    let rec = playerVisuals.get(p.id);
    if (rec && rec.frameId === p.frameId) return rec;
    if (rec) {
      actorsGroup.remove(rec.root);
      if (rec.shadow?.mesh) actorsGroup.remove(rec.shadow.mesh);
      vfx.detachMechFloodlights(p.id);
      vfx.detachMechThrusters?.(p.id);
      vfx.detachOverdriveAura(p.id);
    }

    const teamHex = p.team === 'bravo' ? '#f59e0b' : '#22d3ee';
    const isLocal = p.id === ctx.localPlayerId;
    const liveryId = isLocal ? ctx.userLiveryId || 'pelagic_standard' : null;
    const inst = assetLoader.instantiateModel(p.frameId, {
      isActor: true,
      rimHex: p.team === 'bravo' ? '#fbbf24' : '#67e8f9',
      applyUnderwater: true,
      liveryId,
    });
    if (!inst) return null;

    inst.root.name = `PlayerMech_${p.id}`;
    actorsGroup.add(inst.root);

    const shadow = createMechContactShadow(2.4);
    if (shadow?.mesh) actorsGroup.add(shadow.mesh);

    vfx.attachMechFloodlights(p.id, inst.root, {
      colorHex: p.team === 'bravo' ? '#ffcf86' : '#ffe8ba',
      range: 74,
    });
    vfx.attachMechThrusters?.(p.id, inst.root, {
      offsetX: p.frameId === 'goliath' ? 0.85 : 0.60,
      offsetY: p.frameId === 'goliath' ? 3.05 : 2.62,
      offsetZ: 0.92,
      colorHex: teamHex,
    });
    vfx.attachOverdriveAura(p.id, inst.root, {
      radius: 2.2,
      height: 4.6,
    });

    rec = {
      root: inst.root,
      animCtrl: inst.animCtrl,
      shadow,
      frameId: p.frameId,
      team: p.team,
      lastAnim: 'idle',
      swimLean: 0,
    };
    playerVisuals.set(p.id, rec);
    return rec;
  }

  function applyLocalLivery(liveryId) {
    const ctx = getContext();
    const rec = playerVisuals.get(ctx.localPlayerId);
    if (rec?.root) {
      assetLoader.applyMechLivery(rec.root, liveryId);
    }
  }

  function ensureEnemyVisual(e) {
    let rec = enemyVisuals.get(e.id);
    if (rec) return rec;
    const inst = assetLoader.instantiateModel(e.archetype, {
      isActor: true,
      rimHex: e.isElite ? '#f43f5e' : e.archetype === 'charybdis_leviathan' ? '#fb7185' : '#f59e0b',
      applyUnderwater: true,
    });
    if (!inst) return null;
    inst.root.name = `Enemy_${e.id}_${e.archetype}`;
    if (e.isElite && e.archetype !== 'charybdis_leviathan') {
      inst.root.scale.setScalar(1.18);
    }
    actorsGroup.add(inst.root);

    const shadow = createMechContactShadow(e.archetype === 'charybdis_leviathan' ? 5.4 : 2.6);
    if (shadow?.mesh) actorsGroup.add(shadow.mesh);

    vfx.attachOverdriveAura(e.id, inst.root, {
      radius: e.radiusM * 0.95,
      height: e.radiusM * 1.9,
      mode: 'stagger',
    });

    rec = {
      root: inst.root,
      animCtrl: inst.animCtrl,
      shadow,
      archetype: e.archetype,
      lastAnim: 'idle',
    };
    enemyVisuals.set(e.id, rec);
    return rec;
  }

  function ensureVaultVisual(vault) {
    let rec = vaultVisuals.get(vault.id);
    if (rec) return rec;
    const inst = assetLoader.instantiateModel('prop_salvage_beacon', {
      isActor: false,
      applyUnderwater: true,
    });
    if (!inst) return null;
    inst.root.name = `SalvageVault_${vault.id}`;
    vaultsGroup.add(inst.root);
    rec = { root: inst.root };
    vaultVisuals.set(vault.id, rec);
    return rec;
  }

  let cachedTorpedoTemplate = null;

  function getTorpedoTemplate() {
    if (!cachedTorpedoTemplate) {
      const inst = assetLoader.instantiateModel('prop_harpoon_torpedo', {
        isActor: false,
        applyUnderwater: true,
      });
      if (inst?.root) cachedTorpedoTemplate = inst.root;
    }
    return cachedTorpedoTemplate;
  }

  function ensureProjectileVisual(pr) {
    let rec = projectileVisuals.get(pr.id);
    if (rec) return rec;

    let root = null;
    if (pr.type === 'harpoon' || pr.type === 'torpedo') {
      const tpl = getTorpedoTemplate();
      if (tpl) {
        // Shallow clone shares compiled geometry + underwater shader material (zero mid-combat shader compile!)
        root = tpl.clone(true);
        root.scale.setScalar(pr.type === 'harpoon' ? 0.95 : 1.15);
      }
    }
    if (!root && typeof vfx.createCustomProjectileMesh === 'function') {
      root = vfx.createCustomProjectileMesh(pr.type, pr.team);
    }
    if (!root) {
      const geo = new THREE.SphereGeometry(pr.type === 'plasma_orb' ? 0.58 : 0.24, 16, 12);
      const colHex =
        pr.type === 'shock_lance'
          ? '#22d3ee'
          : pr.type === 'plasma_orb'
            ? '#f43f5e'
            : pr.team === 'bravo'
              ? '#f59e0b'
              : '#38bdf8';
      const mat = new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.92 });
      root = new THREE.Mesh(geo, mat);
      root.userData.isVFX = true;
    }
    projectilesGroup.add(root);
    rec = { root, type: pr.type };
    projectileVisuals.set(pr.id, rec);
    return rec;
  }

  function projectWorldToScreen(worldPos, yOffset = 1.6) {
    if (!worldPos) return null;
    floatingOrigin.worldToSceneVec(worldPos, _tmpProj);
    _tmpProj.y += yOffset;
    _tmpProj.project(camera);
    if (_tmpProj.z >= 1.0 || _tmpProj.z < -1.0) return null;
    const x = (_tmpProj.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-_tmpProj.y * 0.5 + 0.5) * window.innerHeight;
    if (x < 24 || x > window.innerWidth - 24 || y < 24 || y > window.innerHeight - 24) return null;
    return { x, y };
  }

  function syncAllVisuals(dt) {
    const ctx = getContext();
    const { matchState, localPlayerId, inTitleMode, activeLookDevPreset, elapsedSec } = ctx;
    if (!matchState) return;
    const nowMs = performance.now();

    for (let i = 0; i < matchState.players.length; i++) {
      const p = matchState.players[i];
      const rec = ensurePlayerVisual(p);
      if (!rec) continue;

      // Keep Title & Mech Bay showcase focused strictly on the local hero diver-mech (zero photobombing wingmen!)
      const hideInMenu = inTitleMode && p.id !== localPlayerId;
      rec.root.visible = p.alive && !hideInMenu;
      if (hideInMenu) {
        if (rec.shadow?.mesh) rec.shadow.mesh.visible = false;
        vfx.setFloodlightsEnabled(p.id, false);
        vfx.updateMechThrusters?.(p.id, 0, false, '#22d3ee', dt, null);
        vfx.setOverdriveAuraState(p.id, false);
        continue;
      }

      let pos = p.pos;
      let yaw = p.yaw;
      let pitch = p.pitch;
      let roll = p.roll;
      if (p.id !== localPlayerId && p.isHuman) {
        const interp = netcode.sampleInterpolatedPeer(p.id, nowMs);
        if (interp) {
          pos = interp.pos;
          yaw = interp.yaw;
          pitch = interp.pitch;
          roll = interp.roll;
        }
      }

      floatingOrigin.worldToSceneVec(pos, _tmpScenePos);
      const groundY = sampleSeabedHeight(pos[0], pos[2], matchState.seed);
      const basis = buildBasisFromEuler(yaw, pitch, roll);
      _tmpFwd.set(basis.forward[0], basis.forward[1], basis.forward[2]);
      _tmpRight.set(basis.right[0], basis.right[1], basis.right[2]);
      const speedMps = Math.hypot(p.vel[0], p.vel[1], p.vel[2]);

      if (inTitleMode && p.id === localPlayerId) {
        const hoverY = groundY + 3.2 + Math.sin(elapsedSec * 1.35) * 0.22;
        _tmpScenePos.y = hoverY - floatingOrigin.originY;
        rec.swimLean += (0 - rec.swimLean) * Math.min(1, dt * 8.0);
      } else {
        // Dynamic velocity-coupled underwater forward swim lean (up to ~24 deg dive lean while surging/boosting)
        const fwdSpeed =
          p.vel[0] * basis.forward[0] + p.vel[1] * basis.forward[1] + p.vel[2] * basis.forward[2];
        const boostBonus = p.boostActiveTimer > 0 ? -0.14 : 0;
        const targetLean = THREE.MathUtils.clamp(-fwdSpeed * 0.017 + boostBonus, -0.42, 0.20);
        rec.swimLean += (targetLean - rec.swimLean) * Math.min(1, dt * 7.5);
      }

      rec.root.position.copy(_tmpScenePos);
      rec.root.rotation.order = 'YXZ';
      rec.root.rotation.set(pitch + rec.swimLean, yaw, roll);

      if (rec.shadow) {
        if (p.alive) {
          rec.shadow.syncToActor(_tmpScenePos, groundY - floatingOrigin.originY, 16.0);
        } else if (rec.shadow.mesh) {
          rec.shadow.mesh.visible = false;
        }
      }

      if (rec.animCtrl) {
        const targetClip = p.animState || 'idle';
        if (targetClip === 'idle' || targetClip === 'move' || targetClip === 'boost') {
          rec.animCtrl.updateLocomotionWithFootsteps(dt, {
            speedMps,
            grounded: true,
            baseRunSpeed: 18.0,
            walkThreshold: 2.2,
            runThreshold: 14.5,
            idleClip: 'idle',
            walkClip: 'move',
            runClip: 'boost',
          });
        } else {
          rec.animCtrl.play(targetClip, { fadeSec: 0.12, timeScale: 1.0 });
          rec.animCtrl.mixer.update(dt);
        }
        sessionClipsPlayed.add(rec.animCtrl.activeName || targetClip);
      }

      if (p.hitFlashTimer > 0.12) {
        triggerMechHitFlash(rec.root);
      }

      const teamCol = p.team === 'bravo' ? '#f59e0b' : '#22d3ee';
      vfx.setFloodlightsEnabled(p.id, p.alive && p.floodlightOn);
      vfx.updateMechThrusters?.(
        p.id,
        inTitleMode ? 0 : speedMps,
        !inTitleMode && p.boostActiveTimer > 0,
        teamCol,
        dt,
        !inTitleMode ? _tmpScenePos : null
      );
      vfx.updateMechWake(p.id, _tmpScenePos, _tmpFwd, _tmpRight, speedMps, p.boostActiveTimer > 0, teamCol);
      const seabedSceneY = groundY - floatingOrigin.originY;
      vfx.emitSeabedSkimSilt(
        p.id,
        _tmpScenePos,
        seabedSceneY,
        inTitleMode ? 0 : speedMps,
        dt,
        sampleOceanWorld(pos[0], pos[2], matchState.seed).biomeId
      );
      vfx.setOverdriveAuraState(
        p.id,
        !inTitleMode && (p.staggerTimer > 0 || p.boostActiveTimer > 0.15),
        p.staggerTimer > 0 ? 'stagger' : 'overdrive'
      );

      if (p.tether && p.tether.active) {
        _tmpTetherStart.copy(_tmpScenePos).addScaledVector(_tmpRight, -1.25);
        _tmpTetherStart.y += 2.3;
        floatingOrigin.worldToSceneVec(p.tether.anchorPos, _tmpTetherEnd);
        vfx.updateHarpoonTether(p.id, _tmpTetherStart, _tmpTetherEnd, p.tether.reeling ? 1.0 : 0.45, true);
      } else {
        vfx.updateHarpoonTether(p.id, _tmpScenePos, _tmpScenePos, 0, false);
      }
    }

    const activeEnemyIds = new Set();
    for (let i = 0; i < matchState.enemies.length; i++) {
      const e = matchState.enemies[i];
      activeEnemyIds.add(e.id);
      const rec = ensureEnemyVisual(e);
      if (!rec) continue;
      rec.root.visible = e.alive && !inTitleMode;
      if (!e.alive || inTitleMode) {
        if (rec.shadow?.mesh) rec.shadow.mesh.visible = false;
        vfx.setOverdriveAuraState(e.id, false);
        continue;
      }

      floatingOrigin.worldToSceneVec(e.pos, _tmpScenePos);
      rec.root.position.copy(_tmpScenePos);
      rec.root.rotation.order = 'YXZ';
      rec.root.rotation.set(e.pitch * 0.65, e.yaw, Math.sin(e.animPhase) * 0.08);

      if (rec.shadow) {
        const gy = sampleSeabedHeight(e.pos[0], e.pos[2], matchState.seed);
        rec.shadow.syncToActor(_tmpScenePos, gy - floatingOrigin.originY, 20.0);
      }

      if (rec.animCtrl) {
        const clipMap = {
          stagger: 'hit_stagger',
          telegraph: 'harpoon_cast',
          charge: 'boost',
          vortex: 'harpoon_cast',
          flank: 'bank_l',
          march: 'move',
          prowl: 'move',
          stalk: 'move',
          patrol: 'idle',
        };
        const clipName = clipMap[e.animState] || 'move';
        rec.animCtrl.play(clipName, { fadeSec: 0.16, timeScale: e.staggerTimer > 0 ? 0.55 : 1.0 });
        rec.animCtrl.mixer.update(dt);
        sessionClipsPlayed.add(clipName);
      }

      if (e.hitFlashTimer > 0.12) {
        triggerMechHitFlash(rec.root);
      }
      vfx.setOverdriveAuraState(
        e.id,
        e.staggerTimer > 0 || e.telegraphTimer > 0 || e.ramTelegraphTimer > 0 || e.vortexTimer > 0,
        e.staggerTimer > 0 ? 'stagger' : 'overdrive'
      );
    }
    for (const [id, rec] of enemyVisuals.entries()) {
      if (!activeEnemyIds.has(id)) {
        actorsGroup.remove(rec.root);
        if (rec.shadow?.mesh) actorsGroup.remove(rec.shadow.mesh);
        vfx.detachOverdriveAura(id);
        enemyVisuals.delete(id);
      }
    }

    for (let i = 0; i < matchState.salvageVaults.length; i++) {
      const v = matchState.salvageVaults[i];
      const rec = ensureVaultVisual(v);
      if (!rec) continue;
      rec.root.visible = !v.claimed && !inTitleMode;
      if (!v.claimed && !inTitleMode) {
        floatingOrigin.worldToSceneVec(v.pos, _tmpScenePos);
        rec.root.position.copy(_tmpScenePos);
        rec.root.rotation.y = elapsedSec * 0.45 + i;
      }
    }

    const activeProjIds = new Set();
    for (let i = 0; i < matchState.projectiles.length; i++) {
      const pr = matchState.projectiles[i];
      activeProjIds.add(pr.id);
      const rec = ensureProjectileVisual(pr);
      floatingOrigin.worldToSceneVec(pr.pos, _tmpScenePos);
      rec.root.position.copy(_tmpScenePos);

      const vLen = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
      _tmpFwd.set(pr.vel[0] / vLen, pr.vel[1] / vLen, pr.vel[2] / vLen);
      rec.root.lookAt(_tmpScenePos.x + _tmpFwd.x, _tmpScenePos.y + _tmpFwd.y, _tmpScenePos.z + _tmpFwd.z);

      if (
        pr.type === 'torpedo' ||
        pr.type === 'emp_torpedo' ||
        pr.type === 'depth_mortar' ||
        pr.type === 'harpoon' ||
        pr.type === 'plasma_lance'
      ) {
        const wakeCol =
          pr.type === 'harpoon'
            ? '#22d3ee'
            : pr.type === 'emp_torpedo'
              ? '#38bdf8'
              : pr.type === 'plasma_lance'
                ? '#fb923c'
                : '#f59e0b';
        vfx.updateProjectileWake(pr.id, _tmpScenePos, _tmpFwd, {
          colorHex: wakeCol,
          width: pr.type === 'torpedo' || pr.type === 'depth_mortar' ? 0.42 : 0.24,
        });
      }
    }
    for (const [id, rec] of projectileVisuals.entries()) {
      if (!activeProjIds.has(id)) {
        projectilesGroup.remove(rec.root);
        projectileVisuals.delete(id);
      }
    }

    const showTactical = !activeLookDevPreset && !inTitleMode;
    vfx.setTacticalVfxVisible?.(showTactical);
    if (showTactical && typeof vfx.syncTacticalWorldVFX === 'function') {
      vfx.syncTacticalWorldVFX(
        {
          extractions: matchState.extractions || [],
          seaMines: matchState.seaMines || [],
          salvageDrops: matchState.salvageDrops || [],
          decoys: matchState.decoys || [],
          enemies: matchState.enemies || [],
          players: matchState.players || [],
        },
        floatingOrigin,
        elapsedSec,
        dt
      );
    }
  }

  function processSimFeedbackEvents(events) {
    if (!events || events.length === 0) return;
    const ctx = getContext();
    const { matchState, localPlayerId, ui, userScreenShake, userRadioComms, lp } = ctx;
    if (!lp || !matchState) return;

    audioStudio.processSimEvents(events, lp.pos, matchState.enemies);

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.kind === 'projectile_fire' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        const col =
          ev.type === 'plasma_lance' || ev.type === 'depth_mortar'
            ? '#f59e0b'
            : ev.type === 'emp_torpedo'
              ? '#a855f7'
              : '#38bdf8';
        vfx.spawnMuzzleFlash?.(_tmpFxPos, camera, {
          colorHex: col,
          scale: ev.type === 'depth_mortar' || ev.type === 'torpedo' ? 1.45 : 0.9,
        });
        if (ev.ownerId === localPlayerId) {
          ui?.pulseCrosshairRecoil?.();
        }
      } else if (ev.kind === 'acoustic' && ev.event?.type === 'sonar_ping') {
        sharedUniforms.triggerSonarPulse(ev.event.origin, ev.event.radiusM || 420, 3.6);
        if (ev.event.sourceId === localPlayerId) {
          ui?.notifyOnboardingAction?.('sonar');
          ui?.flashContextualPrompt('SONAR PULSE', 1500);
          netcode.sendReliableEvent('sonar_ping', { origin: ev.event.origin, radiusM: ev.event.radiusM });
        }
      } else if (ev.kind === 'boost_dash' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnBoostCavitationBurst?.(_tmpFxPos, camera, '#38bdf8');
      } else if (ev.kind === 'harpoon_latch' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnHarpoonLatchSparks?.(_tmpFxPos, ev.targetKind === 'terrain');
      } else if (ev.kind === 'shock_pulse' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnShockPulseDome?.(_tmpFxPos, camera, { colorHex: '#22d3ee', radius: ev.radiusM || 18 });
        if (ev.playerId === localPlayerId) {
          cameraRig.addTrauma(0.32 * userScreenShake);
          ui?.flashContextualPrompt('SHOCK PULSE', 1400);
        }
      } else if (ev.kind === 'breach_rip' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnCavitationImpact(_tmpFxPos, camera, { colorHex: '#22d3ee', isCrit: true, scale: 2.4 });
        cameraRig.addTrauma(0.55 * userScreenShake);
        inputCtrl.triggerGamepadRumble(0.8, 0.5, 190);
        fixedEngine.triggerHitStop(70);
        if (ev.attackerId === localPlayerId || !ev.attackerId) {
          ui?.flashHitmarker?.({ isCrit: true, isKill: false });
          audioStudio.playHitmarker?.(true, false);
          const sc = projectWorldToScreen(ev.pos, 2.2);
          if (sc) {
            ui?.spawnDamageNumber?.({
              x: sc.x,
              y: sc.y,
              label: ev.siphonHeal ? `BREACH +${ev.siphonHeal} HP` : 'BREACH RIP!',
              isCrit: true,
              color: '#22D3EE',
            });
          }
        }
        ui?.flashContextualPrompt('BREACH RIP', 1800);
      } else if (ev.kind === 'impact' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        const impactCol = ev.staggeredNow ? '#22d3ee' : ev.directCore ? '#fbbf24' : '#f59e0b';
        const isHeavy =
          ev.staggeredNow ||
          ev.type === 'torpedo' ||
          ev.type === 'depth_mortar' ||
          ev.type === 'emp_torpedo' ||
          ev.type === 'enemy_mortar';
        vfx.spawnCavitationImpact(_tmpFxPos, camera, {
          colorHex: impactCol,
          isCrit: Boolean(ev.directCore || ev.staggeredNow),
          scale: ev.staggeredNow ? 2.2 : isHeavy ? 1.75 : 1.0,
        });
        if (ev.staggeredNow) {
          cameraRig.addTrauma(0.45 * userScreenShake);
          inputCtrl.triggerGamepadRumble(0.65, 0.35, 160);
          fixedEngine.triggerHitStop(60);
          ui?.flashContextualPrompt('HULL STAGGER', 1800);
        }
        if (ev.attackerId === localPlayerId && ev.damage > 0) {
          cameraRig.addTrauma((isHeavy ? 0.32 : 0.12) * userScreenShake);
          const isCrit = Boolean(ev.directCore || ev.staggeredNow || ev.rearFlank);
          ui?.flashHitmarker?.({ isCrit, isKill: Boolean(ev.killed) });
          audioStudio.playHitmarker?.(isCrit, Boolean(ev.killed));
          const sc = projectWorldToScreen(ev.pos, 1.8);
          if (sc) {
            ui?.spawnDamageNumber?.({
              x: sc.x,
              y: sc.y,
              amount: ev.damage,
              isCrit,
              label: ev.killed ? `KO ${Math.round(ev.damage)}` : ev.shieldBroken ? 'SHIELD BREAK' : '',
              color: ev.killed ? '#EF4444' : isCrit ? '#FBBF24' : '#F8FAFC',
            });
          }
        } else if (ev.targetId === localPlayerId && ev.damage > 0) {
          cameraRig.addTrauma(0.28 * userScreenShake);
          inputCtrl.triggerGamepadRumble(0.5, 0.3, 120);
          ui?.flashHitVignette?.(Math.min(0.85, 0.35 + ev.damage / 180));
        }
      } else if (ev.kind === 'hydro_graze' && ev.playerId === localPlayerId) {
        floatingOrigin.worldToSceneVec(lp.pos, _tmpFxPos);
        vfx.spawnHydroGrazeFlare?.(_tmpFxPos, camera);
        ui?.flashContextualPrompt('HYDRO GRAZE +12', 1300);
        const sc = projectWorldToScreen(lp.pos, 3.2);
        if (sc) ui?.spawnDamageNumber?.({ x: sc.x, y: sc.y, label: 'GRAZE +12', isCrit: true, color: '#67E8F9' });
      } else if (ev.kind === 'mine_detonate' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnCavitationImpact(_tmpFxPos, camera, { colorHex: '#ef4444', isCrit: true, scale: 2.6 });
        cameraRig.addTrauma(0.60 * userScreenShake);
        inputCtrl.triggerGamepadRumble(0.85, 0.55, 220);
        ui?.flashContextualPrompt('MINE DETONATED', 1600);
      } else if (ev.kind === 'vault_ambush') {
        if (userRadioComms) audioStudio.playRadioDispatch?.('warn');
        ui?.flashRadioCallout?.('VANE: VAULT SWARM INBOUND', 2400);
      } else if (ev.kind === 'salvage_claimed' && ev.playerId === localPlayerId) {
        ui?.notifyOnboardingAction?.('vault');
        ui?.flashContextualPrompt('CARGO LOADED', 1800);
      } else if (ev.kind === 'salvage_pickup' && ev.playerId === localPlayerId) {
        ui?.flashContextualPrompt(`SALVAGE +${Math.round(ev.value || 0)}`, 1500);
      } else if (ev.kind === 'extraction_started') {
        if (ev.team === lp.team) {
          ui?.notifyOnboardingAction?.('extract');
          if (userRadioComms) audioStudio.playRadioDispatch?.('warn');
          ui?.flashRadioCallout?.('VANE: HOLD LIFT-BAG 35S', 2600);
        }
      } else if (ev.kind === 'extraction_complete' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: '#22d3ee', scale: 2.3, sparkCount: 16 });
        if (ev.team === lp.team) {
          if (userRadioComms) audioStudio.playRadioDispatch?.('info');
          ui?.flashRadioCallout?.('VANE: LIFT-BAG SECURED', 2600);
        }
      } else if (ev.kind === 'threat_escalated') {
        if (userRadioComms) audioStudio.playRadioDispatch?.('critical');
        ui?.flashRadioCallout?.(`ABYSS TIER ${ev.threatTier || ev.tier || 2} SURGE`, 2600);
      } else if (ev.kind === 'ally_rebooted') {
        if (userRadioComms) audioStudio.playRadioDispatch?.('info');
        ui?.flashRadioCallout?.('VANE: SQUADMATE ONLINE', 2200);
      } else if (ev.kind === 'hull_scrape' && ev.playerId === localPlayerId) {
        cameraRig.addTrauma(0.16 * userScreenShake);
      } else if (ev.kind === 'leviathan_vortex') {
        if (userRadioComms) audioStudio.playRadioDispatch?.('warn');
        ui?.flashRadioCallout?.('VANE: ANCHOR HARPOON NOW', 2600);
      } else if (ev.kind === 'leviathan_node_break' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: '#f43f5e', scale: 2.6, sparkCount: 20 });
        cameraRig.addTrauma(0.50 * userScreenShake);
        inputCtrl.triggerGamepadRumble(0.75, 0.45, 180);
        ui?.flashContextualPrompt('NODE SHATTERED', 1800);
      } else if (ev.kind === 'leviathan_phase_3') {
        if (userRadioComms) audioStudio.playRadioDispatch?.('warn');
        ui?.flashRadioCallout?.('VANE: CHARYBDIS OVERDRIVE', 2600);
      } else if (ev.kind === 'contract_complete') {
        if (userRadioComms) audioStudio.playRadioDispatch?.('info');
        ui?.flashRadioCallout?.('VANE: CONTRACT COMPLETE', 2600);
      } else if (ev.kind === 'codex_unlocked' && ev.codexId) {
        const added = ui?.unlockCodex?.(ev.codexId);
        if (added) newlyUnlockedCodex.push(ev.codexId);
      }
    }
  }

  function updateHudAndAudio(dt, perf) {
    const ctx = getContext();
    const { matchState, localPlayerId, lp, inTitleMode, activeLookDevPreset, ui } = ctx;
    if (!lp || !matchState) return;

    // Lock-on acquisition dry-cockpit chirp
    if (!inTitleMode && lp.lockTargetId && lp.lockTargetId !== lastLockTargetId) {
      audioStudio.playLockAcquired?.();
    }
    lastLockTargetId = lp.lockTargetId || null;

    let lockScreenPos = null;
    if (lp.lockTargetId && !inTitleMode) {
      const target =
        matchState.enemies.find((e) => e.id === lp.lockTargetId && e.alive) ||
        matchState.players.find((p) => p.id === lp.lockTargetId && p.alive);
      if (target) {
        floatingOrigin.worldToSceneVec(target.pos, _tmpProj);
        _tmpProj.y += target.radiusM * 0.5;
        _tmpProj.project(camera);
        if (_tmpProj.z < 1.0) {
          lockScreenPos = {
            x: (_tmpProj.x * 0.5 + 0.5) * window.innerWidth,
            y: (-_tmpProj.y * 0.5 + 0.5) * window.innerHeight,
            hpRatio: target.hp / Math.max(1, target.maxHp),
            resonanceRatio:
              target.staggerTimer > 0 ? 1.0 : (target.resonance || 0) / Math.max(1, target.maxResonance || 100),
            staggered: target.staggerTimer > 0,
            name: target.name || ENEMY_ARCHETYPES[target.archetype]?.displayName || 'TARGET',
          };
        }
      }
    }

    const bearingBlips = [];
    const pushBlip = (worldPos, kind, strength = 1.0) => {
      const dx = worldPos[0] - lp.pos[0];
      const dz = worldPos[2] - lp.pos[2];
      const dist = Math.hypot(dx, dz);
      if (dist < 4 || dist > 680) return;
      const worldAngle = Math.atan2(-dx, -dz);
      let relAngle = worldAngle - lp.yaw;
      while (relAngle > Math.PI) relAngle -= Math.PI * 2;
      while (relAngle < -Math.PI) relAngle += Math.PI * 2;
      bearingBlips.push({ relAngleRad: relAngle, distM: dist, kind, strength });
    };

    for (const ac of matchState.acousticEvents) {
      if (ac.sourceId !== localPlayerId) {
        const k = ac.type === 'leviathan_roar' ? 'leviathan' : ac.sourceTeam === 'bravo' ? 'bravo' : 'salvage';
        pushBlip(ac.origin, k, ac.strength);
      }
    }
    for (const e of matchState.enemies) {
      if (e.alive && e.archetype === 'charybdis_leviathan') pushBlip(e.pos, 'leviathan', 1.2);
    }
    for (const v of matchState.salvageVaults) {
      if (!v.claimed) pushBlip(v.pos, 'salvage', 0.85);
    }
    if (matchState.mode === 'pvpve_2v2') {
      for (const pl of matchState.players) {
        if (pl.alive && pl.team !== lp.team) pushBlip(pl.pos, 'bravo', 1.0);
      }
    }

    const basis = buildBasisFromEuler(lp.yaw, lp.pitch, 0);
    audioStudio.updateListener(lp.pos, basis.forward, basis.up);
    const boss = matchState.enemies.find((e) => e.alive && e.archetype === 'charybdis_leviathan');
    const bossDist = boss
      ? Math.hypot(boss.pos[0] - lp.pos[0], boss.pos[1] - lp.pos[1], boss.pos[2] - lp.pos[2])
      : 999;
    const extractionActive = !!(matchState.extractions && matchState.extractions.some((ex) => ex.status === 'active'));
    audioStudio.updateEnvironment({
      depthM: lp.depthM,
      speedMps: Math.hypot(lp.vel[0], lp.vel[1], lp.vel[2]),
      boostActive: lp.boostActiveTimer > 0,
      crushStress: lp.crushStress,
      staggered: lp.staggerTimer > 0,
      combatIntensity: Math.min(1, matchState.projectiles.length * 0.12 + (lp.lockTargetId ? 0.35 : 0.08)),
      bossProximity: Math.max(0, Math.min(1, 1.0 - bossDist / 260)),
      extractionActive,
    });

    const inLookDevMode = !!activeLookDevPreset;
    let bossHud = null;
    if (boss && bossDist <= 260 && !inTitleMode && !inLookDevMode) {
      bossHud = {
        visible: true,
        name: 'CHARYBDIS',
        hp: boss.hp,
        maxHp: boss.maxHp,
        hpRatio: boss.hp / Math.max(1, boss.maxHp),
        phase: boss.phase || 1,
        vortexActive: (boss.vortexTimer || 0) > 0,
      };
    }

    let incomingThreatAngleRad = null;
    if (!inTitleMode && !inLookDevMode) {
      let threatPos = null;
      let bestThreatD = 1e9;
      for (let i = 0; i < matchState.enemies.length; i++) {
        const e = matchState.enemies[i];
        if (!e.alive || !(e.telegraphTimer > 0 || e.ramTelegraphTimer > 0 || e.vortexTimer > 0)) continue;
        const d = Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]);
        if (d < 130 && d < bestThreatD) {
          bestThreatD = d;
          threatPos = e.pos;
        }
      }
      if (!threatPos) {
        for (let i = 0; i < matchState.projectiles.length; i++) {
          const pr = matchState.projectiles[i];
          if (pr.team === lp.team) continue;
          const d = Math.hypot(pr.pos[0] - lp.pos[0], pr.pos[1] - lp.pos[1], pr.pos[2] - lp.pos[2]);
          if (d < 44 && d < bestThreatD) {
            bestThreatD = d;
            threatPos = pr.pos;
          }
        }
      }
      if (threatPos) {
        const wAng = Math.atan2(-(threatPos[0] - lp.pos[0]), -(threatPos[2] - lp.pos[2]));
        let rel = wAng - lp.yaw;
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        incomingThreatAngleRad = rel;
      }
    }

    const worldMarkers = [];
    if (!inTitleMode && !inLookDevMode) {
      const projectMarker = (worldPos, yOff, kind, label, progress) => {
        if (worldMarkers.length >= 4) return;
        const sc = projectWorldToScreen(worldPos, yOff);
        if (!sc) return;
        worldMarkers.push({ visible: true, x: sc.x, y: sc.y, progress, label, kind });
      };

      for (let i = 0; i < matchState.players.length; i++) {
        const pl = matchState.players[i];
        if (!pl.alive && pl.team === lp.team && pl.id !== lp.id) {
          const d = Math.hypot(pl.pos[0] - lp.pos[0], pl.pos[2] - lp.pos[2]);
          if (d < 160) {
            projectMarker(pl.pos, 3.0, 'reboot', 'REBOOT [F]', Math.min(1, (pl.rebootProgress || 0) / 3.5));
          }
        }
      }
      if (Array.isArray(matchState.extractions)) {
        let bestEx = null;
        let bestExDist = 220;
        for (let i = 0; i < matchState.extractions.length; i++) {
          const ex = matchState.extractions[i];
          const d = Math.hypot(ex.pos[0] - lp.pos[0], ex.pos[2] - lp.pos[2]);
          if (ex.status === 'active') {
            bestEx = ex;
            break;
          }
          if (ex.status === 'idle' && (lp.carriedSalvage || 0) >= 150 && d < bestExDist) {
            bestExDist = d;
            bestEx = ex;
          }
        }
        if (bestEx) {
          const rem = Math.max(0, Math.ceil((bestEx.durationSec || 35) - (bestEx.progressSec || 0)));
          const lbl = bestEx.status === 'active' ? `LIFT ${rem}S` : 'LIFT [F]';
          const prog =
            bestEx.status === 'active' ? (bestEx.progressSec || 0) / Math.max(1, bestEx.durationSec || 35) : 0;
          projectMarker(bestEx.pos, 4.5, 'lift', lbl, prog);
        }
      }
      let bestVault = null;
      let bestVaultDist = 180;
      for (let i = 0; i < matchState.salvageVaults.length; i++) {
        const v = matchState.salvageVaults[i];
        if (v.claimed) continue;
        const d = Math.hypot(v.pos[0] - lp.pos[0], v.pos[2] - lp.pos[2]);
        if (d < bestVaultDist) {
          bestVaultDist = d;
          bestVault = v;
        }
      }
      if (bestVault) {
        const lbl =
          bestVault.winchProgress > 0.02 ? `VAULT ${Math.round(bestVault.winchProgress * 100)}%` : 'VAULT [F]';
        projectMarker(bestVault.pos, 3.6, 'vault', lbl, bestVault.winchProgress || 0);
      }
      if (Array.isArray(matchState.salvageDrops)) {
        for (let i = 0; i < matchState.salvageDrops.length; i++) {
          const dr = matchState.salvageDrops[i];
          const d = Math.hypot(dr.pos[0] - lp.pos[0], dr.pos[2] - lp.pos[2]);
          if (d < 140) {
            projectMarker(dr.pos, 2.4, 'drop', `DROP +${Math.round(dr.value || 0)}`, 1.0);
            break;
          }
        }
      }
    }

    ui.updateHud({
      player: lp,
      state: matchState,
      lockScreenPos,
      bearingBlips,
      bossHud,
      worldMarkers,
      incomingThreatAngleRad,
      inLookDevMode,
      fps: perf.fps,
    });

    if ((matchState.matchStatus === 'victory' || matchState.matchStatus === 'defeat') && !matchResultShown && !inTitleMode) {
      matchResultShown = true;
      const won = matchState.matchStatus === 'victory' && matchState.winnerTeam === lp.team;
      if (won) audioStudio.playVictoryFanfare?.();
      else audioStudio.playDefeatHorn?.();

      const earned = matchState.teamScores[lp.team] || 0;
      const contractBonus = won && matchState.contract?.completed ? matchState.contract.bonusSalvage || 0 : 0;
      ui.showMatchResult({
        victory: won,
        operationId: matchState.operationId || 'op_1_sunlit_shelf',
        salvageEarned: earned,
        contractBonus,
        contractCompleted: Boolean(matchState.contract?.completed),
        maxDepthM: Math.round(matchState.stats.maxDepthReachedM),
        breachRips: matchState.stats.breachRipsCount,
        kills: lp.kills || 0,
        hydroGrazes: matchState.stats.hydroGrazesCount || 0,
        leviathanSlain: Boolean(matchState.stats.leviathanSlain),
        reinforcementsLeft: matchState.reinforcements?.[lp.team] ?? 0,
        timeSec: matchState.timeSec || 180,
        newlyUnlockedCodex: [...newlyUnlockedCodex],
      });
    }
  }

  return {
    playerVisuals,
    enemyVisuals,
    projectileVisuals,
    vaultVisuals,
    sessionClipsPlayed,
    resetMatchTracking,
    clearVisualRegistries,
    prewarmProjectiles: () => {
      const tpl = getTorpedoTemplate();
      if (tpl && !tpl.parent) {
        tpl.visible = true;
        projectilesGroup.add(tpl);
        return () => {
          projectilesGroup.remove(tpl);
        };
      }
      return () => {};
    },
    ensurePlayerVisual,
    ensureEnemyVisual,
    ensureVaultVisual,
    applyLocalLivery,
    syncAllVisuals,
    processSimFeedbackEvents,
    updateHudAndAudio,
  };
}
