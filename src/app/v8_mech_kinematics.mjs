// Ironreef v8.0: Layered Procedural Kinematics & 3D Recoil Springs over Frozen v7 Mech Rigs.
// Strictly non-destructive (zero GLB edits, zero SHA-256 changes). Drives seafloor stride vs.
// hydro-glide swim crossfade, spring-damper per-shot arm recoil, harpoon brace, [R] steam-vent
// radiator posture, parry shield snap, and barrel thermal-glow emissive tint. Zero per-frame allocs.

import * as THREE from 'three';

const _tmpQ = new THREE.Quaternion();
const _tmpParentQ = new THREE.Quaternion();
const _tmpRootQ = new THREE.Quaternion();
const _tmpAxis = new THREE.Vector3();

function normName(raw) {
  return String(raw || '').trim().toLowerCase().replace(/[.\-\s_]+/g, '');
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

let _rootQuatValid = false;
function beginRootQuatCache(root) {
  if (!root) { _rootQuatValid = false; return; }
  root.getWorldQuaternion(_tmpRootQ);
  _rootQuatValid = true;
}

function applyLocalPitch(root, bone, angleRad) {
  if (!root || !bone || !bone.parent || Math.abs(angleRad) < 1e-4) return;
  if (!_rootQuatValid) root.getWorldQuaternion(_tmpRootQ);
  bone.parent.getWorldQuaternion(_tmpParentQ);
  _tmpAxis.set(1, 0, 0).applyQuaternion(_tmpRootQ).applyQuaternion(_tmpParentQ.invert()).normalize();
  _tmpQ.setFromAxisAngle(_tmpAxis, angleRad);
  bone.quaternion.premultiply(_tmpQ);
}

function applyLocalRoll(root, bone, angleRad) {
  if (!root || !bone || !bone.parent || Math.abs(angleRad) < 1e-4) return;
  if (!_rootQuatValid) root.getWorldQuaternion(_tmpRootQ);
  bone.parent.getWorldQuaternion(_tmpParentQ);
  _tmpAxis.set(0, 0, 1).applyQuaternion(_tmpRootQ).applyQuaternion(_tmpParentQ.invert()).normalize();
  _tmpQ.setFromAxisAngle(_tmpAxis, angleRad);
  bone.quaternion.premultiply(_tmpQ);
}

function applyLocalYaw(root, bone, angleRad) {
  if (!root || !bone || !bone.parent || Math.abs(angleRad) < 1e-4) return;
  if (!_rootQuatValid) root.getWorldQuaternion(_tmpRootQ);
  bone.parent.getWorldQuaternion(_tmpParentQ);
  _tmpAxis.set(0, 1, 0).applyQuaternion(_tmpRootQ).applyQuaternion(_tmpParentQ.invert()).normalize();
  _tmpQ.setFromAxisAngle(_tmpAxis, angleRad);
  bone.quaternion.premultiply(_tmpQ);
}

/**
 * Scan a loaded mech rig once to cache procedural limb/weapon bones & base quaternions.
 */
export function cacheV8KinematicsRig(root) {
  const bones = {
    hips: null,
    spine: null,
    thighL: null,
    thighR: null,
    shinL: null,
    shinR: null,
    upperArmR: null,
    foreArmR: null,
    upperArmL: null,
    foreArmL: null,
    weaponRifle: null,
  };
  const weaponMaterials = [];
  if (root && typeof root.traverse === 'function') {
    root.traverse((obj) => {
      const k = normName(obj.name);
      if (!bones.hips && (k === 'hips' || k === 'pelvis' || k === 'rootpelvis')) bones.hips = obj;
      else if (!bones.spine && (k === 'spine02' || k === 'spine01' || k === 'chest' || k === 'torso')) bones.spine = obj;
      else if (!bones.thighL && (k === 'thighl' || k === 'uplegl' || k === 'upperlegl')) bones.thighL = obj;
      else if (!bones.thighR && (k === 'thighr' || k === 'uplegr' || k === 'upperlegr')) bones.thighR = obj;
      else if (!bones.shinL && (k === 'shinl' || k === 'lowlegl' || k === 'lowerlegl' || k === 'calfl')) bones.shinL = obj;
      else if (!bones.shinR && (k === 'shinr' || k === 'lowlegr' || k === 'lowerlegr' || k === 'calfr')) bones.shinR = obj;
      else if (!bones.upperArmR && k === 'upperarmr') bones.upperArmR = obj;
      else if (!bones.foreArmR && k === 'forearmr') bones.foreArmR = obj;
      else if (!bones.upperArmL && k === 'upperarml') bones.upperArmL = obj;
      else if (!bones.foreArmL && k === 'forearml') bones.foreArmL = obj;
      else if (!bones.weaponRifle && (k === 'weaponrifle' || k === 'gunr' || k === 'cannonr')) bones.weaponRifle = obj;

      if (obj.isMesh && obj.material && /weapon|gun|cannon|barrel/i.test(obj.name)) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i];
          if (m && m.emissive && !weaponMaterials.includes(m)) {
            weaponMaterials.push(m);
          }
        }
      }
    });
  }
  const baseHipsY = bones.hips ? bones.hips.position.y : 0;
  const boneState = {};
  for (const k of Object.keys(bones)) {
    boneState[k] = {
      baseQ: new THREE.Quaternion(),
      outQ: new THREE.Quaternion(),
      applied: false,
    };
  }
  return {
    bones,
    boneState,
    weaponMaterials,
    baseHipsY,
    recoilPos: 0,
    recoilVel: 0,
    harpoonBrace: 0,
    parryGuard: 0,
    ventPose: 0,
    walkBlend: 0,
    lastHeat: 0,
  };
}

function syncBoneBase(rig, key) {
  const bone = rig.bones[key];
  const st = rig.boneState[key];
  if (!bone || !st) return null;
  if (st.applied && Math.abs(bone.quaternion.dot(st.outQ)) > 0.99985) {
    bone.quaternion.copy(st.baseQ);
  } else {
    st.baseQ.copy(bone.quaternion);
  }
  return bone;
}

function commitBoneOut(rig, key) {
  const bone = rig.bones[key];
  const st = rig.boneState[key];
  if (!bone || !st) return;
  st.outQ.copy(bone.quaternion);
  st.applied = true;
}

/**
 * Trigger a spring-damper weapon kick impulse on shot discharge.
 */
export function triggerV8RecoilImpulse(rig, strength = 1.0) {
  if (!rig) return;
  rig.recoilVel += Math.max(0.25, Math.min(2.2, strength)) * 5.6;
}

/**
 * Apply layered procedural locomotion, recoil springs, harpoon brace, parry guard, steam-vent posture,
 * and heroic combat-ready showcase stance (Title & Hangar — eliminates stiff mannequin A-poses!).
 */
export function applyV8MechKinematics(rig, mechRoot, player, dt = 1 / 60, { showcaseMode = false } = {}) {
  if (!rig || !mechRoot || !player) return;
  const safeDt = Math.max(0, Math.min(0.05, Number(dt) || 1 / 60));
  beginRootQuatCache(mechRoot);

  if (showcaseMode) {
    // Authoritative combat-ready idle breathing stance for Title & Hangar (arms tucked inward, knees athletic)
    rig.showcaseTime = (rig.showcaseTime || 0) + safeDt;
    const breath = Math.sin(rig.showcaseTime * 1.45) * 0.032;
    const sway = Math.sin(rig.showcaseTime * 0.72) * 0.025;
    const hips = syncBoneBase(rig, 'hips');
    if (hips) {
      hips.position.y = rig.baseHipsY - 0.08 + breath * 0.65;
      applyLocalYaw(mechRoot, hips, 0.08 + sway * 0.4);
      commitBoneOut(rig, 'hips');
    }
    const spine = syncBoneBase(rig, 'spine');
    if (spine) {
      applyLocalPitch(mechRoot, spine, -0.055 + breath * 0.45);
      applyLocalYaw(mechRoot, spine, -0.10 - sway * 0.3);
      commitBoneOut(rig, 'spine');
    }
    const thighL = syncBoneBase(rig, 'thighL');
    const thighR = syncBoneBase(rig, 'thighR');
    const shinL = syncBoneBase(rig, 'shinL');
    const shinR = syncBoneBase(rig, 'shinR');
    if (thighL) { applyLocalPitch(mechRoot, thighL, -0.08); applyLocalRoll(mechRoot, thighL, 0.05); commitBoneOut(rig, 'thighL'); }
    if (thighR) { applyLocalPitch(mechRoot, thighR, 0.10); applyLocalRoll(mechRoot, thighR, -0.05); commitBoneOut(rig, 'thighR'); }
    if (shinL) { applyLocalPitch(mechRoot, shinL, -0.12); commitBoneOut(rig, 'shinL'); }
    if (shinR) { applyLocalPitch(mechRoot, shinR, -0.14); commitBoneOut(rig, 'shinR'); }

    const upperArmR = syncBoneBase(rig, 'upperArmR');
    const foreArmR = syncBoneBase(rig, 'foreArmR');
    const weaponRifle = syncBoneBase(rig, 'weaponRifle');
    const upperArmL = syncBoneBase(rig, 'upperArmL');
    const foreArmL = syncBoneBase(rig, 'foreArmL');
    const rifleParented = Boolean(
      weaponRifle &&
        (weaponRifle.parent === foreArmR ||
          weaponRifle.parent === upperArmR ||
          weaponRifle.parent?.parent === foreArmR)
    );
    if (weaponRifle && !rifleParented) {
      // Frozen v6 Specter rig stores WeaponRifle outside the right arm chain; keep arm locked onto grip!
      if (upperArmR) { applyLocalRoll(mechRoot, upperArmR, -0.03); applyLocalPitch(mechRoot, upperArmR, 0.025 + breath * 0.18); commitBoneOut(rig, 'upperArmR'); }
      if (foreArmR) { applyLocalPitch(mechRoot, foreArmR, 0.03); commitBoneOut(rig, 'foreArmR'); }
      applyLocalPitch(mechRoot, weaponRifle, 0.02 + breath * 0.16);
      commitBoneOut(rig, 'weaponRifle');
    } else {
      if (upperArmR) { applyLocalRoll(mechRoot, upperArmR, -0.34); applyLocalPitch(mechRoot, upperArmR, 0.18 + breath * 0.35); commitBoneOut(rig, 'upperArmR'); }
      if (foreArmR) { applyLocalPitch(mechRoot, foreArmR, 0.42); commitBoneOut(rig, 'foreArmR'); }
      if (weaponRifle) { applyLocalPitch(mechRoot, weaponRifle, -0.08 + breath * 0.25); commitBoneOut(rig, 'weaponRifle'); }
    }
    if (upperArmL) { applyLocalRoll(mechRoot, upperArmL, 0.32); applyLocalPitch(mechRoot, upperArmL, 0.12 - breath * 0.25); commitBoneOut(rig, 'upperArmL'); }
    if (foreArmL) { applyLocalPitch(mechRoot, foreArmL, 0.34); commitBoneOut(rig, 'foreArmL'); }
    return;
  }

  // 1. Damped weapon-arm recoil spring (k=240, c=22)
  const springK = 240.0;
  const springC = 22.0;
  const acc = -springK * rig.recoilPos - springC * rig.recoilVel;
  rig.recoilVel += acc * safeDt;
  rig.recoilPos = clamp(rig.recoilPos + rig.recoilVel * safeDt, -0.15, 0.36);

  // 2. Smooth procedural pose weights
  const targetWalk = player.locomotionMode === 'seafloor_walk' ? 1.0 : 0.0;
  rig.walkBlend += (targetWalk - rig.walkBlend) * (1.0 - Math.exp(-9.0 * safeDt));
  const targetBrace = player.tether?.active || (player.harpoonAnimTimer || 0) > 0 ? 1.0 : 0.0;
  rig.harpoonBrace += (targetBrace - rig.harpoonBrace) * (1.0 - Math.exp(-11.0 * safeDt));
  const targetParry = player.parryBuffer && (player.parryBuffer.activeTimer > 0 || player.parryBuffer.wardGraceTimer > 0) ? 1.0 : 0.0;
  rig.parryGuard += (targetParry - rig.parryGuard) * (1.0 - Math.exp(-18.0 * safeDt));
  const targetVent = (player.steamVentTimer || 0) > 0 ? 1.0 : 0.0;
  rig.ventPose += (targetVent - rig.ventPose) * (1.0 - Math.exp(-12.0 * safeDt));

  const horizSpd = Array.isArray(player.vel) ? Math.hypot(player.vel[0] || 0, player.vel[2] || 0) : 0;
  const speed01 = clamp(horizSpd / 14.0, 0, 1);
  const stridePhase = Number(player.stridePhase) || 0;
  const swimPhase = Number(player.animPhase) || 0;

  // 3. Seafloor Walk Stride vs. Hydrodynamic Forward Dive-Glide Stance (zero treadmill-jogging boot sole!)
  const walkSwing = Math.sin(stridePhase) * 0.42 * speed01 * rig.walkBlend;
  const kneeBendL = Math.max(0, Math.cos(stridePhase)) * 0.48 * speed01 * rig.walkBlend;
  const kneeBendR = Math.max(0, -Math.cos(stridePhase)) * 0.48 * speed01 * rig.walkBlend;
  const swimBase = (1.0 - rig.walkBlend);
  const swimOsc = Math.sin(swimPhase * 1.45) * (0.06 + 0.09 * speed01);

  const thighL = syncBoneBase(rig, 'thighL');
  const thighR = syncBoneBase(rig, 'thighR');
  const shinL = syncBoneBase(rig, 'shinL');
  const shinR = syncBoneBase(rig, 'shinR');
  const readyStance = rig.walkBlend * (1.0 - Math.min(1, speed01 * 2.5));
  if (thighL) { applyLocalPitch(mechRoot, thighL, clamp(walkSwing - 0.10 * readyStance + (0.16 + swimOsc * 0.65) * swimBase, -0.44, 0.46)); commitBoneOut(rig, 'thighL'); }
  if (thighR) { applyLocalPitch(mechRoot, thighR, clamp(-walkSwing + 0.12 * readyStance + (0.28 - swimOsc * 0.65) * swimBase, -0.44, 0.46)); commitBoneOut(rig, 'thighR'); }
  if (shinL) { applyLocalPitch(mechRoot, shinL, clamp(-kneeBendL - 0.14 * readyStance - 0.12 * swimBase, -0.52, 0.08)); commitBoneOut(rig, 'shinL'); }
  if (shinR) { applyLocalPitch(mechRoot, shinR, clamp(-kneeBendR - 0.16 * readyStance - 0.18 * swimBase, -0.52, 0.08)); commitBoneOut(rig, 'shinR'); }

  const hips = syncBoneBase(rig, 'hips');
  if (hips) {
    const bobWalk = Math.abs(Math.sin(stridePhase)) * 0.14 * speed01 * rig.walkBlend;
    const bobSwim = Math.sin(swimPhase * 0.9) * 0.055 * swimBase;
    hips.position.y = rig.baseHipsY - 0.09 * readyStance + bobWalk + bobSwim;
    if (rig.walkBlend < 0.5) {
      applyLocalPitch(mechRoot, hips, clamp((-0.14 - 0.10 * speed01) * swimBase, -0.32, 0.0));
    } else if (readyStance > 0.05) {
      applyLocalYaw(mechRoot, hips, 0.08 * readyStance);
    }
    commitBoneOut(rig, 'hips');
  }

  // 4. Spine bracing / cohesive forward dive lean / athletic ready lean / [R] thermal radiator open pose
  const spine = syncBoneBase(rig, 'spine');
  if (spine) {
    const diveLean = (-0.08 - 0.08 * speed01) * swimBase - 0.06 * readyStance;
    const braceBack = 0.09 * rig.recoilPos + 0.14 * rig.ventPose;
    applyLocalPitch(mechRoot, spine, clamp(diveLean + braceBack, -0.26, 0.24));
    if (rig.walkBlend > 0.05 && speed01 > 0.1) {
      applyLocalYaw(mechRoot, spine, -Math.sin(stridePhase) * 0.09 * speed01 * rig.walkBlend);
    } else if (readyStance > 0.05) {
      applyLocalYaw(mechRoot, spine, -0.10 * readyStance);
    }
    commitBoneOut(rig, 'spine');
  }

  // 5. Right weapon arm spring recoil & lowered combat-ready patrol grip
  const upperArmR = syncBoneBase(rig, 'upperArmR');
  const foreArmR = syncBoneBase(rig, 'foreArmR');
  const weaponRifle = syncBoneBase(rig, 'weaponRifle');
  if (upperArmR) { applyLocalPitch(mechRoot, upperArmR, clamp(0.16 + 0.42 * rig.recoilPos - 0.22 * rig.ventPose, -0.35, 0.55)); applyLocalRoll(mechRoot, upperArmR, -0.22 * rig.walkBlend); commitBoneOut(rig, 'upperArmR'); }
  if (foreArmR) { applyLocalPitch(mechRoot, foreArmR, clamp(0.24 + 0.56 * rig.recoilPos, -0.2, 0.62)); commitBoneOut(rig, 'foreArmR'); }
  if (weaponRifle) { applyLocalPitch(mechRoot, weaponRifle, clamp(0.48 * rig.recoilPos, -0.2, 0.45)); commitBoneOut(rig, 'weaponRifle'); }

  // 6. Left arm harpoon winch brace, Counter-Pulse Parry guard snap & Steam-Vent flare
  const upperArmL = syncBoneBase(rig, 'upperArmL');
  const foreArmL = syncBoneBase(rig, 'foreArmL');
  if (upperArmL) {
    const walkCounter = -Math.sin(stridePhase) * 0.22 * speed01 * rig.walkBlend;
    applyLocalPitch(mechRoot, upperArmL, clamp(walkCounter + 0.24 * rig.harpoonBrace + 0.62 * rig.parryGuard - 0.34 * rig.ventPose, -0.45, 0.68));
    applyLocalRoll(mechRoot, upperArmL, clamp(0.20 * rig.walkBlend + 0.38 * rig.parryGuard + 0.26 * rig.ventPose, -0.25, 0.48));
    commitBoneOut(rig, 'upperArmL');
  }
  if (foreArmL) {
    applyLocalPitch(mechRoot, foreArmL, clamp(0.18 * rig.harpoonBrace + 0.35 * rig.parryGuard, -0.2, 0.45));
    commitBoneOut(rig, 'foreArmL');
  }

  // 7. Superheated barrel thermal glow (subtle amber-white heat tint > 35% heat; cleanly resets to 0!)
  const heat01 = clamp((Number(player.weaponHeat) || 0) / 100, 0, 1);
  if (rig.weaponMaterials.length > 0 && (Math.abs(heat01 - rig.lastHeat) > 0.015 || (heat01 <= 0.32 && rig.lastHeat > 0.32))) {
    rig.lastHeat = heat01;
    const hot = clamp((heat01 - 0.32) / 0.68, 0, 1);
    for (let i = 0; i < rig.weaponMaterials.length; i++) {
      const m = rig.weaponMaterials[i];
      if (!m?.emissive) continue;
      if (hot > 0.01) {
        m.emissive.setRGB(1.0 * hot, 0.42 * hot, 0.12 * hot);
        m.emissiveIntensity = hot * 1.4;
      } else {
        m.emissive.setRGB(0, 0, 0);
        m.emissiveIntensity = 0;
      }
    }
  }
}
