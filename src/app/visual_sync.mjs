// Ironreef: Actor/Vault/Projectile Visual Sync, Dynamic Underwater Swim Kinesthetics,
// Dorsal Thrusters, Complete Combat Juice Event Dispatch & HUD/Audio Integration.

import * as THREE from 'three';
import { ENEMY_ARCHETYPES, MECH_FRAMES } from '../sim/constants.mjs';
import { sampleOceanWorld, sampleSeabedHeight } from '../sim/world_gen.mjs';
import { buildBasisFromEuler } from '../sim/physics.mjs';
import { createMechContactShadow, triggerMechHitFlash } from '../rendering/ocean_vfx.mjs';
import {
  createCursedRelicOrbitalRig,
  createEliteMutatorCrestRig,
  createSoftFresnelFieldMesh,
} from '../rendering/v3_combat_vfx_polish.mjs';
import { createV3TitleStage, ONLINE_SQUAD_PAD_OFFSETS } from '../world/v3_title_stage.mjs';
import { createV3TrenchShelfVisuals } from '../world/v3_trench_shelves.mjs';
import { createV16CavesAndMiningWorld } from '../world/v16_caves_and_mining_world.mjs';
import { createV16AbyssalFaunaWorld } from '../world/v16_abyssal_fauna_world.mjs';
import { setV7FaunaObstacles } from '../world/v7_ambient_fauna.mjs';
import { applyV5BiomechanicalHoverPose } from '../rendering/v5_agx_optics.mjs';
import { createV5BiomeEventsVFX } from '../rendering/v5_biome_events_vfx.mjs';
import { getSharedChunkManager } from '../world/ocean_chunk_manager.mjs';
import { resolveUnifiedWaypoint } from '../sim/v12_wayfinding_and_quests.mjs';
import { computeDefeatTelemetryBonus } from '../sim/v12_rewards_and_progression.mjs';
import { attachV12MechUpgradeRig, disposeV12MechUpgradeRig, updateV12MechUpgradeRig } from '../rendering/v12_mech_upgrade_visuals.mjs';

const _tmpScenePos = new THREE.Vector3();
const _tmpInterpPos = [0, 0, 0];
const _tmpFwd = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();
const _tmpProj = new THREE.Vector3();
const _tmpTetherStart = new THREE.Vector3();
const _tmpTetherEnd = new THREE.Vector3();
const _tmpFxPos = new THREE.Vector3();
const _tmpMuzzleScene = new THREE.Vector3();
const _tmpMuzzleAltScene = new THREE.Vector3();
const _tmpMuzzleHarpScene = new THREE.Vector3();
const _tmpRootQ = new THREE.Quaternion();
const _tmpParentQ = new THREE.Quaternion();
const _tmpDeltaQ = new THREE.Quaternion();
const _tmpAxis = new THREE.Vector3();
const _tmpCamAimDir = new THREE.Vector3(0, 0, -1);
const _bearingBlipsBuf = [];
const _worldMarkersBuf = [];
const _enemyClipMap = Object.freeze({
  stagger: 'hit_stagger', telegraph: 'harpoon_cast', lance_telegraph: 'harpoon_cast',
  laser_grid: 'harpoon_cast', tether_shield: 'harpoon_cast', latch_drain: 'boost',
  swarm_rush: 'boost', charge: 'boost', vortex: 'harpoon_cast', flank: 'bank_l',
  march: 'move', prowl: 'move', stalk: 'move', escort: 'move', patrol: 'idle',
});

// Exact measured aim-pose glTF local-space muzzle coordinates from Blender 5.2 v6.0 rigs (+X right, +Y up, -Z forward)
const FALLBACK_MUZZLE_LOCAL = Object.freeze({
  breaker: Object.freeze({
    primary: [1.9967, 2.617, -1.6156],
    secondary: [2.1377, 2.6276, -1.5886],
    harpoon: [-2.0761, 2.8026, -1.297],
  }),
  goliath: Object.freeze({
    primary: [2.587, 2.8819, -1.7588],
    secondary: [2.5925, 2.8224, -1.7642],
    harpoon: [-2.6164, 3.0657, -1.4887],
  }),
  specter: Object.freeze({
    primary: [1.6797, 2.2327, -1.7556],
    secondary: [1.6793, 2.2827, -1.7557],
    harpoon: [1.7122, 2.1261, -1.5764],
  }),
});

function normalizeRigName(raw) {
  return String(raw || '').trim().toLowerCase().replace(/[.\-\s]+/g, '_');
}

function cacheMechRigHandles(root) {
  const sockets = { primary: null, secondary: null, harpoon: null };
  const fallbackSockets = { tip: null, grip: null };
  const aimBones = {
    spine: null,
    upperArmR: null,
    foreArmR: null,
    weaponRifle: null,
    upperArmL: null,
    foreArmL: null,
  };
  if (!root || typeof root.traverse !== 'function') return { sockets, aimBones };

  root.traverse((obj) => {
    const norm = normalizeRigName(obj.name);
    if (!norm) return;
    // Match both dotted/underscored ('upperarm_r') and Three.js PropertyBinding-sanitized ('upperarmR' -> 'upperarmr') names!
    const compact = norm.replace(/_/g, '');
    if (norm === 'muzzle_primary' || compact === 'muzzleprimary') sockets.primary = obj;
    else if (norm === 'muzzle_secondary' || compact === 'muzzlesecondary') sockets.secondary = obj;
    else if (norm === 'muzzle_harpoon' || compact === 'muzzleharpoon') sockets.harpoon = obj;
    else if (compact === 'tip' && !fallbackSockets.tip) fallbackSockets.tip = obj;
    else if (compact === 'grip' && !fallbackSockets.grip) fallbackSockets.grip = obj;

    if (norm === 'spine_02' || compact === 'spine02') aimBones.spine = obj;
    else if (norm === 'upperarm_r' || compact === 'upperarmr') aimBones.upperArmR = obj;
    else if (norm === 'forearm_r' || compact === 'forearmr') aimBones.foreArmR = obj;
    else if (norm === 'weapon_rifle' || compact === 'weaponrifle') aimBones.weaponRifle = obj;
    else if (norm === 'upperarm_l' || compact === 'upperarml') aimBones.upperArmL = obj;
    else if (norm === 'forearm_l' || compact === 'forearml') aimBones.foreArmL = obj;
  });

  if (!sockets.primary && fallbackSockets.tip) sockets.primary = fallbackSockets.tip;
  if (!sockets.harpoon && fallbackSockets.grip) sockets.harpoon = fallbackSockets.grip;
  return { sockets, aimBones };
}

const AIM_BONE_KEYS = Object.freeze(['spine', 'upperArmR', 'foreArmR', 'weaponRifle', 'upperArmL', 'foreArmL']);

function createAimBaseQuats() {
  return {
    spine: new THREE.Quaternion(),
    upperArmR: new THREE.Quaternion(),
    foreArmR: new THREE.Quaternion(),
    weaponRifle: new THREE.Quaternion(),
    upperArmL: new THREE.Quaternion(),
    foreArmL: new THREE.Quaternion(),
  };
}

function restoreAimBaseQuats(rec) {
  if (!rec?.hasBaseAimQuats || !rec.aimBones || !rec.baseAimQuats) return;
  for (let i = 0; i < AIM_BONE_KEYS.length; i++) {
    const k = AIM_BONE_KEYS[i];
    const bone = rec.aimBones[k];
    if (bone) bone.quaternion.copy(rec.baseAimQuats[k]);
  }
}

function snapshotAimBaseQuats(rec) {
  if (!rec?.aimBones || !rec.baseAimQuats) return;
  for (let i = 0; i < AIM_BONE_KEYS.length; i++) {
    const k = AIM_BONE_KEYS[i];
    const bone = rec.aimBones[k];
    if (bone) rec.baseAimQuats[k].copy(bone.quaternion);
  }
  rec.hasBaseAimQuats = true;
}

/**
 * Roll-independent procedural pitch around the mech root's local +X (right) axis.
 * Positive angleRad always pitches forward (-Z) cleanly UP toward +Y regardless of Blender bone roll.
 */
function applyMechLocalPitchToBone(mechRoot, bone, angleRad) {
  if (!mechRoot || !bone || !bone.parent || Math.abs(angleRad) < 1e-4) return;
  mechRoot.getWorldQuaternion(_tmpRootQ);
  bone.parent.getWorldQuaternion(_tmpParentQ);
  _tmpAxis.set(1, 0, 0).applyQuaternion(_tmpRootQ).applyQuaternion(_tmpParentQ.invert()).normalize();
  _tmpDeltaQ.setFromAxisAngle(_tmpAxis, angleRad);
  bone.quaternion.premultiply(_tmpDeltaQ);
}

const RELIC_TIER_HEX = Object.freeze({
  shallow_core: 0x22d3ee,
  twilight_relic: 0xf59e0b,
  abyssal_heart: 0x38bdf8,
  hadal_artifact: 0x6366f1,
  hadal_singularity: 0x818cf8,
});

const ELITE_MUTATOR_HEX = Object.freeze({
  overcharged_capacitor: '#fbbf24',
  brine_carapace: '#34d399',
  sonar_jammer: '#c084fc',
  default: '#f43f5e',
});

const PING_TYPE_HEX = Object.freeze({
  attack: 0xef4444,
  extract: 0x22d3ee,
  regroup: 0x10b981,
  relic: 0xfbbf24,
});

const OVERDRIVE_FRAME_HEX = Object.freeze({
  breaker: '#22d3ee',
  goliath: '#f59e0b',
  specter: '#c084fc',
});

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
  cameraCtrl = null,
  fixedEngine,
  inputCtrl,
  biolumRig = null,
  chunkManager = null,
  titleStage = null,
  trenchShelves = null,
  getContext,
} = {}) {
  const playerVisuals = new Map();
  const enemyVisuals = new Map();
  const projectileVisuals = new Map();
  const vaultVisuals = new Map();
  const recycledPlayerVisuals = new Map();
  const recycledEnemyVisuals = new Map();
  const recycledVaultVisuals = [];
  let _recycleSeq = 1;
  const _activeEnemyIds = new Set();
  const _activeProjIds = new Set();
  const sessionClipsPlayed = new Set();
  const pendingModelKeys = new Set();
  const prevKrakenPylonAlive = new Map();
  const victimHitstopTimers = new Map();
  const instantiationBudget = { active: false, used: 0, max: 1 };

  let lastLockTargetId = null;
  let matchResultShown = false;
  let newlyUnlockedCodex = [];

  // Pre-allocated v2.0 + v3.0 World Visual Pools (Kraken pylons/lasers/core, Depth Relics, Quick-Pings, Mag-Lock clamps, Cursed Orbitals, Elite Crests)
  const v2Group = new THREE.Group();
  v2Group.name = 'Ironreef_V2VisualSyncOverlays';
  const v2Parent = actorsGroup?.parent || vaultsGroup?.parent || actorsGroup;
  if (v2Parent) v2Parent.add(v2Group);

  const stageHostScene = v2Parent?.parent || v2Parent || null;
  const v3TitleStage =
    titleStage ||
    createV3TitleStage({
      scene: stageHostScene,
      assetLoader,
      sharedUniforms,
      floatingOrigin,
    });
  const v3TrenchShelves =
    trenchShelves ||
    createV3TrenchShelfVisuals({
      scene: stageHostScene,
      assetLoader,
      sharedUniforms,
      floatingOrigin,
    });
  const v5BiomeEvents = createV5BiomeEventsVFX({
    scene: stageHostScene,
    assetLoader,
    sharedUniforms,
    floatingOrigin,
  });
  const v16CavesMining = createV16CavesAndMiningWorld({
    scene: stageHostScene,
    assetLoader,
    sharedUniforms,
    floatingOrigin,
    vfx,
  });
  const v16AbyssalFauna = createV16AbyssalFaunaWorld({
    scene: stageHostScene,
    assetLoader,
    sharedUniforms,
    floatingOrigin,
  });

  const markVfxObj = (o) => {
    o.userData.isVFX = true;
    o.castShadow = false;
    o.receiveShadow = false;
    return o;
  };

  // A. Kraken-Core 3 Sculpted Industrial Thermal Cooling Pylon Pods + Conduit Links + Crimson Laser Grid + Exposed Core
  const pylonHaloGeo = new THREE.SphereGeometry(2.35, 16, 12);
  const pylonConduitGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.0, 8, 1, true);
  pylonConduitGeo.translate(0, 0.5, 0);
  pylonConduitGeo.rotateX(Math.PI * 0.5);
  const makePylonThermalHaloMat = () =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: sharedUniforms?.uTime || { value: 0.0 },
        uHeat: { value: 0.45 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 n = normalMatrix * normal;
          vN = n / max(length(n), 0.0001);
          vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uHeat;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndotv = clamp(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001)), 0.0, 1.0);
          float core = pow(max(ndotv, 0.0001), 2.6);
          float pulse = 0.84 + 0.16 * sin(uTime * 7.5);
          vec3 col = mix(vec3(1.0, 0.34, 0.06), vec3(1.0, 0.85, 0.42), core * uHeat) * (1.05 + uHeat * 0.9) * pulse;
          float a = clamp(core * (0.24 + 0.28 * uHeat), 0.0, 0.56);
          if (a < 0.008) discard;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.2)), a);
        }
      `,
    });

  const krakenPylons = Array.from({ length: 3 }, (_, idx) => {
    const grp = new THREE.Group();
    grp.name = `Ironreef_KrakenPylon_${idx}`;
    const haloMat = makePylonThermalHaloMat();
    const halo = markVfxObj(new THREE.Mesh(pylonHaloGeo, haloMat));
    const conduitMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const conduit = markVfxObj(new THREE.Mesh(pylonConduitGeo, conduitMat));
    conduit.visible = false;
    grp.add(halo);
    grp.visible = false;
    v2Group.add(grp, conduit);
    return { grp, halo, haloMat, conduit, conduitMat, glbRoot: null, emissiveMats: [] };
  });

  function ensureKrakenPylonGlb(slot) {
    if (slot.glbRoot) return true;
    if (instantiationBudget.active && instantiationBudget.used >= instantiationBudget.max) return false;
    if (!requestModelLazily('prop_salvage_beacon', true)) return false;
    const inst = assetLoader.instantiateModel('prop_salvage_beacon', {
      isActor: true,
      isEnemy: true,
      rimHex: '#fb923c',
      applyUnderwater: true,
    });
    if (!inst?.root) return false;
    if (instantiationBudget.active) instantiationBudget.used++;
    const pod = inst.root;
    pod.scale.set(1.22, 1.48, 1.22);
    pod.position.set(0, -1.78, 0);
    const darkTitanium = new THREE.Color(0x4b5563);
    const thermalAmber = new THREE.Color('#ff6b14');
    pod.traverse((o) => {
      if (!o.isMesh || o.userData?.isCollider || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (let m = 0; m < mats.length; m++) {
        const mat = mats[m];
        if (!(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) continue;
        if (mat.color) mat.color.multiply(darkTitanium);
        mat.metalness = Math.max(mat.metalness ?? 0.4, 0.55);
        mat.roughness = Math.min(Math.max(mat.roughness ?? 0.5, 0.38), 0.52);
        if (mat.emissive) {
          mat.emissive.copy(thermalAmber);
          mat.emissiveIntensity = 0.52;
          slot.emissiveMats.push(mat);
        }
      }
    });
    slot.grp.add(pod);
    slot.glbRoot = pod;
    return true;
  }

  const laserBeamGeo = new THREE.CylinderGeometry(0.24, 0.24, 184.0, 10, 1, true);
  laserBeamGeo.rotateZ(Math.PI * 0.5); // spans -92m..+92m along local X
  const laserOuterGeo = new THREE.CylinderGeometry(0.76, 0.76, 184.0, 10, 1, true);
  laserOuterGeo.rotateZ(Math.PI * 0.5);
  const krakenLaserGroup = markVfxObj(new THREE.Group());
  krakenLaserGroup.name = 'Ironreef_KrakenLaserGrid';
  const krakenLaserCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffd1dc, transparent: true, opacity: 0.84, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const krakenLaserOuterMat = new THREE.MeshBasicMaterial({
    color: 0xef4444, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  krakenLaserGroup.add(
    markVfxObj(new THREE.Mesh(laserBeamGeo, krakenLaserCoreMat)),
    markVfxObj(new THREE.Mesh(laserOuterGeo, krakenLaserOuterMat))
  );
  krakenLaserGroup.visible = false;
  v2Group.add(krakenLaserGroup);

  const krakenCoreGeo = new THREE.SphereGeometry(3.2, 18, 12);
  const krakenCoreMat = new THREE.MeshBasicMaterial({
    color: 0xff5a1f, transparent: true, opacity: 0.68, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const krakenCoreGlow = markVfxObj(new THREE.Mesh(krakenCoreGeo, krakenCoreMat));
  krakenCoreGlow.name = 'Ironreef_KrakenExposedCore';
  krakenCoreGlow.visible = false;
  v2Group.add(krakenCoreGlow);

  // B. Depth-Tier Relics Pool (28 deep-anchored titanium salvage pedestals — clearly grounded even in dark chasms!)
  const relicCoreGeo = new THREE.CylinderGeometry(0.28, 0.30, 0.56, 8);
  const relicPedestalGeo = new THREE.LatheGeometry([
    new THREE.Vector2(1.18, -4.15), new THREE.Vector2(0.72, -0.55), new THREE.Vector2(1.24, -0.70),
    new THREE.Vector2(0.88, -0.34), new THREE.Vector2(0.52, -0.37), new THREE.Vector2(0.44, -0.19),
    new THREE.Vector2(0.32, -0.19), new THREE.Vector2(0.32, 0.21), new THREE.Vector2(0.52, 0.21),
    new THREE.Vector2(0.44, 0.39), new THREE.Vector2(0.0, 0.39),
  ], 8);
  const relicCollarMat = new THREE.MeshStandardMaterial({ color: 0x3b4d63, emissive: 0x16293d, emissiveIntensity: 0.42, roughness: 0.54, metalness: 0.68 });
  const relicRingGeo = new THREE.TorusGeometry(0.86, 0.036, 6, 20);
  relicRingGeo.rotateX(Math.PI * 0.5);
  const relicSpireGeo = new THREE.CylinderGeometry(0.025, 0.10, 1.4, 8, 1, true);
  relicSpireGeo.translate(0, 0.7, 0);
  const relicSlots = Array.from({ length: 28 }, (_, idx) => {
    const grp = markVfxObj(new THREE.Group());
    grp.name = `Ironreef_DepthRelic_${idx}`;
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.62, roughness: 0.34, metalness: 0.62,
    });
    const spireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pedestal = markVfxObj(new THREE.Mesh(relicPedestalGeo, relicCollarMat));
    const core = markVfxObj(new THREE.Mesh(relicCoreGeo, coreMat));
    const ring = markVfxObj(new THREE.Mesh(relicRingGeo, spireMat)); ring.position.y = -0.34;
    const spire = markVfxObj(new THREE.Mesh(relicSpireGeo, spireMat));
    grp.add(pedestal, core, ring, spire);
    grp.visible = false;
    v2Group.add(grp);
    return { grp, core, ring, spire, coreMat, spireMat };
  });

  // C. Tactical Quick-Ping 3D World Pillars (8 slots — soft Fresnel projection, zero flat ground rings)
  const pingPillarGeo = new THREE.CylinderGeometry(0.14, 0.42, 12.0, 10, 1, true);
  pingPillarGeo.translate(0, 6.0, 0);
  const pingSlots = Array.from({ length: 8 }, (_, idx) => {
    const grp = markVfxObj(new THREE.Group());
    grp.name = `Ironreef_QuickPing_${idx}`;
    const mat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pillar = markVfxObj(new THREE.Mesh(pingPillarGeo, mat));
    const ringField = createSoftFresnelFieldMesh(2.85, '#22d3ee', sharedUniforms, {
      opacity: 0.62, pulseSpeed: 3.6, dashFreq: 8.0, ringRadius: 0.80, ringWidth: 0.085,
    });
    const ring = ringField.mesh;
    grp.add(pillar, ring);
    grp.visible = false;
    v2Group.add(grp);
    return { grp, pillar, ring, ringField, mat };
  });

  // D. Seabed Mag-Lock Ground Clamps Pool (4 slots — soft axial-feathered Fresnel boot anchors, strictly <= 3.5m)
  const magStrutGeo = new THREE.CylinderGeometry(0.032, 0.11, 1.0, 10, 1, true);
  magStrutGeo.translate(0, 0.5, 0);
  const makeMagAnchorStrutMat = () =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: sharedUniforms?.uTime || { value: 0.0 },
        uColor: { value: new THREE.Color('#38bdf8') },
        uOpacity: { value: 0.55 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 n = normalMatrix * normal;
          vN = n / max(length(n), 0.0001);
          vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
          float fresnel = pow(max(ndotv, 0.0001), 2.1);
          float axial = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y));
          float pulse = 0.78 + 0.22 * sin(vUv.y * 16.0 + uTime * 9.0);
          float alpha = clamp(fresnel * axial * pulse * uOpacity, 0.0, 0.62);
          if (alpha < 0.005) discard;
          vec3 col = mix(uColor, vec3(0.85, 0.98, 1.0), fresnel * 0.45) * 1.35;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(3.5)), alpha);
        }
      `,
    });
  const magClampSlots = Array.from({ length: 4 }, (_, idx) => {
    const grp = markVfxObj(new THREE.Group());
    grp.name = `Ironreef_MagLockClamp_${idx}`;
    const mat = makeMagAnchorStrutMat();
    const ringField = createSoftFresnelFieldMesh(1.95, '#38bdf8', sharedUniforms, {
      opacity: 0.56, pulseSpeed: 4.2, dashFreq: 6.0, ringRadius: 0.80, ringWidth: 0.08,
    });
    const ring = ringField.mesh;
    const struts = [];
    for (let s = 0; s < 3; s++) {
      const ang = (s / 3) * Math.PI * 2 + 0.35;
      const st = markVfxObj(new THREE.Mesh(magStrutGeo, mat));
      st.position.set(Math.cos(ang) * 0.92, 0, Math.sin(ang) * 0.92);
      st.rotation.set(Math.sin(ang) * 0.14, 0, -Math.cos(ang) * 0.14);
      grp.add(st);
      struts.push(st);
    }
    grp.add(ring);
    grp.visible = false;
    v2Group.add(grp);
    return { grp, ring, ringField, struts, mat };
  });

  // E. v3.0 Cursed Relic Glowing Carrier Orbitals (4 slots) & Depth-Tier Elite Mutator Crests (10 slots)
  const cursedOrbitalSlots = Array.from({ length: 4 }, (_, idx) => {
    const rig = createCursedRelicOrbitalRig(sharedUniforms);
    if (rig?.group) {
      rig.group.name = `Ironreef_CursedOrbitals_${idx}`;
      v2Group.add(rig.group);
    }
    return rig;
  });
  const eliteCrestSlots = Array.from({ length: 10 }, (_, idx) => {
    const rig = createEliteMutatorCrestRig(sharedUniforms);
    if (rig?.mesh) {
      rig.mesh.name = `Ironreef_EliteMutatorCrest_${idx}`;
      v2Group.add(rig.mesh);
    }
    return rig;
  });

  function requestModelLazily(key, allowFetch) {
    if (!assetLoader || !key) return false;
    if (assetLoader.modelCache?.has(key)) return true;
    if (allowFetch && !pendingModelKeys.has(key) && typeof assetLoader.ensureModelLoaded === 'function') {
      pendingModelKeys.add(key);
      assetLoader.ensureModelLoaded(key).finally(() => pendingModelKeys.delete(key));
    }
    return false;
  }

  function resetMatchTracking() {
    lastLockTargetId = null;
    matchResultShown = false;
    newlyUnlockedCodex = [];
    prevKrakenPylonAlive.clear();
    victimHitstopTimers.clear();
  }

  function disposeVisualRoot(root, animCtrl = null, shadow = null) {
    if (animCtrl?.mixer && typeof animCtrl.mixer.stopAllAction === 'function') {
      try {
        animCtrl.mixer.stopAllAction();
        if (root && typeof animCtrl.mixer.uncacheRoot === 'function') animCtrl.mixer.uncacheRoot(root);
      } catch (_) {}
    }
    if (shadow?.mesh?.material && typeof shadow.mesh.material.dispose === 'function') {
      try { shadow.mesh.material.dispose(); } catch (_) {}
    }
    if (shadow?.mesh?.geometry && !shadow.mesh.geometry.userData?.isShared && typeof shadow.mesh.geometry.dispose === 'function') {
      try { shadow.mesh.geometry.dispose(); } catch (_) {}
    }
    if (!root || typeof root.traverse !== 'function') return;
    const disposedMats = new Set();
    const disposedGeos = new Set();
    root.traverse((obj) => {
      if (obj.isSkinnedMesh && obj.skeleton && typeof obj.skeleton.dispose === 'function') {
        try { obj.skeleton.dispose(); } catch (_) {}
      }
      if (obj.userData?.ownsGeometry && obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        try { obj.geometry.dispose(); } catch (_) {}
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let m = 0; m < mats.length; m++) {
          const mat = mats[m];
          if (!mat || disposedMats.has(mat)) continue;
          if (!obj.userData?._sharedWithTemplate && (mat.userData?.isClonedInstance || obj.userData?.ownsMaterial)) {
            disposedMats.add(mat);
            for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
              const t = mat[slot];
              if (t && t.userData?._v4OwnedPlaceholder && !t.userData?._v4SharedSingleton) {
                try { t.dispose?.(); } catch (_) {}
              }
            }
            try { mat.dispose(); } catch (_) {}
          }
        }
      }
    });
  }

  function clearVisualRegistries() {
    for (const [id, v] of playerVisuals.entries()) {
      const bucket = recycledPlayerVisuals.get(v.frameId) || [];
      if (bucket.length < 2) {
        const poolKeyId = `__pool_p_${_recycleSeq++}`;
        v.root.visible = false;
        if (v.shadow?.mesh) v.shadow.mesh.visible = false;
        vfx.setFloodlightsEnabled?.(id, false);
        vfx.setOverdriveAuraState?.(id, false);
        vfx.rebindEntityAttachments?.(id, poolKeyId);
        v.vfxId = poolKeyId;
        bucket.push(v);
        recycledPlayerVisuals.set(v.frameId, bucket);
      } else {
        vfx.detachMechFloodlights(id);
        vfx.detachMechThrusters?.(id);
        vfx.detachOverdriveAura(id);
        actorsGroup.remove(v.root);
        if (v.shadow?.mesh) actorsGroup.remove(v.shadow.mesh);
        disposeV12MechUpgradeRig(v.v12UpgradeRig);
        disposeVisualRoot(v.root, v.animCtrl, v.shadow);
      }
    }
    playerVisuals.clear();

    for (const [id, v] of enemyVisuals.entries()) {
      const pk = v.poolKey || v.archetype;
      const bucket = recycledEnemyVisuals.get(pk) || [];
      if (bucket.length < 12) {
        const poolKeyId = `__pool_e_${_recycleSeq++}`;
        v.root.visible = false;
        if (v.shadow?.mesh) v.shadow.mesh.visible = false;
        vfx.setOverdriveAuraState?.(id, false);
        vfx.rebindEntityAttachments?.(id, poolKeyId);
        v.vfxId = poolKeyId;
        bucket.push(v);
        recycledEnemyVisuals.set(pk, bucket);
      } else {
        vfx.detachOverdriveAura(id);
        actorsGroup.remove(v.root);
        if (v.shadow?.mesh) actorsGroup.remove(v.shadow.mesh);
        disposeVisualRoot(v.root, v.animCtrl, v.shadow);
      }
    }
    enemyVisuals.clear();

    for (const v of projectileVisuals.values()) {
      projectilesGroup.remove(v.root);
      disposeVisualRoot(v.root, null, null);
    }
    projectileVisuals.clear();

    for (const v of vaultVisuals.values()) {
      if (recycledVaultVisuals.length < 16) {
        v.root.visible = false;
        recycledVaultVisuals.push(v);
      } else {
        vaultsGroup.remove(v.root);
        disposeVisualRoot(v.root, null, null);
      }
    }
    vaultVisuals.clear();
    vfx.resetMatchState?.();

    for (let i = 0; i < krakenPylons.length; i++) {
      krakenPylons[i].grp.visible = false;
      krakenPylons[i].conduit.visible = false;
    }
    krakenLaserGroup.visible = false;
    krakenCoreGlow.visible = false;
    for (let i = 0; i < relicSlots.length; i++) relicSlots[i].grp.visible = false;
    for (let i = 0; i < pingSlots.length; i++) pingSlots[i].grp.visible = false;
    for (let i = 0; i < magClampSlots.length; i++) magClampSlots[i].grp.visible = false;
    for (let i = 0; i < cursedOrbitalSlots.length; i++) if (cursedOrbitalSlots[i]?.group) cursedOrbitalSlots[i].group.visible = false;
    for (let i = 0; i < eliteCrestSlots.length; i++) if (eliteCrestSlots[i]?.mesh) eliteCrestSlots[i].mesh.visible = false;
    v3TrenchShelves?.setVisible?.(false);
    v5BiomeEvents?.setVisible?.(false);
    v16CavesMining?.setVisible?.(false);
    v16AbyssalFauna?.setVisible?.(false);
  }

  function ensurePlayerVisual(p) {
    const ctx = getContext();
    let rec = playerVisuals.get(p.id);
    if (rec && rec.frameId === p.frameId) return rec;
    const teamHex = p.team === 'bravo' ? '#f59e0b' : '#22d3ee';
    const isLocal = p.id === ctx.localPlayerId;
    if (!isLocal && instantiationBudget.active && instantiationBudget.used >= instantiationBudget.max) {
      return null;
    }
    const screenNow = String(ctx.ui?.getScreen?.() || 'TITLE').toUpperCase();
    const allowFetch = !ctx.inTitleMode || isLocal || screenNow === 'ONLINE';
    if (!requestModelLazily(p.frameId, allowFetch)) return rec || null;
    if (rec) {
      actorsGroup.remove(rec.root);
      if (rec.shadow?.mesh) actorsGroup.remove(rec.shadow.mesh);
      vfx.detachMechFloodlights(p.id);
      vfx.detachMechThrusters?.(p.id);
      vfx.detachOverdriveAura(p.id);
      disposeV12MechUpgradeRig(rec.v12UpgradeRig);
      disposeVisualRoot(rec.root, rec.animCtrl, rec.shadow);
    }
    const liveryId = isLocal ? ctx.userLiveryId || 'pelagic_standard' : null;
    const pBucket = recycledPlayerVisuals.get(p.frameId);
    let reused = pBucket && pBucket.length > 0 ? pBucket.pop() : null;
    if (reused) {
      reused.root.name = `PlayerMech_${p.id}`;
      reused.root.userData.entityId = p.id;
      reused.root.visible = true;
      if (reused.shadow?.mesh) reused.shadow.mesh.visible = true;
      if (liveryId && liveryId !== reused.liveryId) {
        assetLoader.applyMechLivery(reused.root, liveryId);
        reused.liveryId = liveryId;
      }
      reused.animCtrl?.play?.('idle', { fadeSec: 0.0 });
      vfx.rebindEntityAttachments?.(reused.vfxId || p.id, p.id);
      reused.vfxId = p.id;
      reused.team = p.team; reused.lastAnim = 'idle'; reused.swimLean = 0; reused.smoothedAimPitch = 0;
      reused.combatReadyTimer = 0; reused.goliathReadyLift = p.frameId === 'goliath' ? 0.56 : 0;
      reused.recoilKick = 0; reused.altBarrel = false; reused.hasBaseAimQuats = false;
      playerVisuals.set(p.id, reused);
      return reused;
    }
    const inst = assetLoader.instantiateModel(p.frameId, {
      isActor: true,
      rimHex: p.team === 'bravo' ? '#fbbf24' : '#67e8f9',
      applyUnderwater: true,
      liveryId,
    });
    if (!inst) return null;
    if (!isLocal && instantiationBudget.active) instantiationBudget.used++;

    inst.root.name = `PlayerMech_${p.id}`;
    inst.root.userData.entityId = p.id;
    actorsGroup.add(inst.root);

    const { sockets, aimBones } = cacheMechRigHandles(inst.root);

    const shadow = createMechContactShadow(2.05, { opacity: 0.82, yOffset: 0.04 });
    if (shadow?.mesh) actorsGroup.add(shadow.mesh);

    vfx.attachMechFloodlights(p.id, inst.root, {
      colorHex: p.team === 'bravo' ? '#ffcf86' : '#ffdca8',
      range: 135,
      angle: Math.PI * 0.19,
      priority: isLocal ? 10 : 1,
    });
    vfx.attachMechThrusters?.(p.id, inst.root, {
      frameId: p.frameId,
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
      v12UpgradeRig: attachV12MechUpgradeRig(inst.root, p.frameId),
      frameId: p.frameId,
      liveryId,
      team: p.team,
      lastAnim: 'idle',
      swimLean: 0,
      smoothedAimPitch: 0,
      combatReadyTimer: 0,
      goliathReadyLift: p.frameId === 'goliath' ? 0.56 : 0,
      recoilKick: 0,
      altBarrel: false,
      sockets,
      aimBones,
      baseAimQuats: createAimBaseQuats(),
      hasBaseAimQuats: false,
    };
    playerVisuals.set(p.id, rec);
    return rec;
  }

  function getPlayerMuzzleScenePosition(playerId, kind = 'primary', outVec = _tmpMuzzleScene) {
    const rec = playerVisuals.get(playerId);
    if (!rec?.root) return null;
    const sock =
      kind === 'harpoon'
        ? (rec.sockets?.harpoon || rec.sockets?.primary)
        : kind === 'secondary' || kind === 'primaryAlt'
          ? (rec.sockets?.secondary || rec.sockets?.primary)
          : rec.sockets?.primary;
    if (sock) {
      sock.updateWorldMatrix(true, false);
      sock.getWorldPosition(outVec);
      return outVec;
    }
    const specOffsets = MECH_FRAMES[rec.frameId]?.muzzleOffsets;
    const table = FALLBACK_MUZZLE_LOCAL[rec.frameId] || FALLBACK_MUZZLE_LOCAL.breaker;
    const specSlot = kind === 'secondary' ? 'primaryAlt' : kind;
    const off = specOffsets?.[specSlot] || specOffsets?.primary || table[kind] || table.primary;
    rec.root.updateMatrixWorld();
    outVec.set(off[0], off[1], off[2]).applyMatrix4(rec.root.matrixWorld);
    return outVec;
  }

  /**
   * Expose live world-space gun-barrel muzzle coordinates for the local player mech
   * so main.mjs / input_controller can pass them into control.muzzleWorldHint!
   */
  function getLocalMuzzleWorldPositions() {
    const ctx = getContext();
    const rec = playerVisuals.get(ctx?.localPlayerId);
    if (!rec?.root) return null;
    const ox = floatingOrigin?.originX || 0;
    const oy = floatingOrigin?.originY || 0;
    const oz = floatingOrigin?.originZ || 0;

    const pScene = getPlayerMuzzleScenePosition(ctx.localPlayerId, 'primary', _tmpMuzzleScene);
    const sScene = getPlayerMuzzleScenePosition(ctx.localPlayerId, 'secondary', _tmpMuzzleAltScene);
    const hScene = getPlayerMuzzleScenePosition(ctx.localPlayerId, 'harpoon', _tmpMuzzleHarpScene);
    if (!pScene) return null;

    const primary = [pScene.x + ox, pScene.y + oy, pScene.z + oz];
    const secondary = sScene ? [sScene.x + ox, sScene.y + oy, sScene.z + oz] : [...primary];
    const harpoon = hScene ? [hScene.x + ox, hScene.y + oy, hScene.z + oz] : [...primary];

    const lp = ctx?.lp;
    let aimDir = [0, 0, -1];
    if (lp) {
      const b = buildBasisFromEuler(lp.yaw || 0, lp.pitch || 0, 0);
      aimDir = [b.forward[0], b.forward[1], b.forward[2]];
    }
    return {
      primary,
      primaryAlt: secondary,
      secondary,
      harpoon,
      activePrimary: rec.altBarrel ? secondary : primary,
      aimDir,
      hasRiggedSockets: Boolean(rec.sockets?.primary || rec.sockets?.harpoon),
    };
  }

  function applyLocalLivery(liveryId) {
    const ctx = getContext();
    const rec = playerVisuals.get(ctx.localPlayerId);
    if (rec?.root) {
      assetLoader.applyMechLivery(rec.root, liveryId);
      rec.liveryId = liveryId;
    }
  }

  function ensureEnemyVisual(e) {
    let rec = enemyVisuals.get(e.id);
    if (rec) return rec;
    if (instantiationBudget.active && instantiationBudget.used >= instantiationBudget.max) return null;
    const ctx = getContext();
    const lp = ctx.lp;
    const isBoss = e.archetype === 'kraken_core' || e.archetype === 'charybdis_leviathan';
    const distToPlayer =
      lp?.pos && e.pos ? Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]) : 0;
    const allowFetch = !ctx.inTitleMode && (isBoss || distToPlayer <= 220);
    if (!requestModelLazily(e.archetype, allowFetch)) return null;
    const rimHex =
      e.archetype === 'kraken_core'
        ? '#fb923c'
        : e.archetype === 'shield_tender'
          ? '#67e8f9'
          : e.archetype === 'leech_swarmer'
            ? '#38bdf8'
            : e.isElite
              ? '#f43f5e'
              : e.archetype === 'charybdis_leviathan'
                ? '#fb7185'
                : '#f59e0b';
    const poolKey = `${e.archetype}|${e.id === 'hunt_void_monarch' ? 'monarch' : e.isElite ? 'elite' : 'std'}`;
    const eBucket = recycledEnemyVisuals.get(poolKey);
    if (eBucket && eBucket.length > 0) {
      const rv = eBucket.pop();
      rv.root.name = `Enemy_${e.id}_${e.archetype}`;
      rv.root.visible = true;
      if (rv.shadow?.mesh) rv.shadow.mesh.visible = true;
      rv.animCtrl?.play?.('idle', { fadeSec: 0.0 });
      rv.lastAnim = 'idle';
      vfx.rebindEntityAttachments?.(rv.vfxId || e.id, e.id);
      rv.vfxId = e.id;
      enemyVisuals.set(e.id, rv);
      return rv;
    }
    const inst = assetLoader.instantiateModel(e.archetype, {
      isActor: true,
      isEnemy: true,
      rimHex,
      applyUnderwater: true,
    });
    if (!inst) return null;
    if (instantiationBudget.active) instantiationBudget.used++;
    inst.root.name = `Enemy_${e.id}_${e.archetype}`;
    if (e.isElite && e.archetype !== 'charybdis_leviathan' && e.archetype !== 'kraken_core') {
      inst.root.scale.setScalar(1.18);
    } else if (e.archetype === 'charybdis_leviathan' || e.archetype === 'kraken_core') {
      if (e.archetype === 'charybdis_leviathan') inst.root.scale.setScalar(e.id === 'hunt_void_monarch' ? 1.48 : 1.24);
      inst.root.traverse((o) => {
        if (!o.isMesh) return;
        o.frustumCulled = false;
        if (e.archetype !== 'charybdis_leviathan' || !o.material) return;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (let mi = 0; mi < ms.length; mi++) {
          const m = ms[mi];
          if (!m) continue;
          if (/WeakNode/i.test(String(m.name || ''))) {
            if (m.color) m.color.setHex(0x164e63);
            if (m.emissive) m.emissive.setHex(0x0ea5e9);
            m.emissiveIntensity = 0.28;
            continue;
          }
          if (m.emissive) {
            const hasEm = (m.emissive.r + m.emissive.g + m.emissive.b) > 0.05;
            if (!hasEm) m.emissive.setHex(e.id === 'hunt_void_monarch' ? 0x0e7490 : 0x1e3a5f);
            m.emissiveIntensity = Math.max(m.emissiveIntensity || 0, hasEm ? 1.45 : 0.65);
          }
          if (m.color) m.color.offsetHSL(0, 0.05, 0.14);
        }
      });
    }
    actorsGroup.add(inst.root);

    const shadowR =
      e.archetype === 'kraken_core'
        ? 6.4
        : e.archetype === 'charybdis_leviathan'
          ? 5.4
          : e.archetype === 'leech_swarmer'
            ? 1.3
            : e.archetype === 'shield_tender'
              ? 2.0
              : 2.6;
    const shadow = createMechContactShadow(shadowR);
    if (shadow?.mesh) actorsGroup.add(shadow.mesh);

    vfx.attachOverdriveAura(e.id, inst.root, {
      radius: (e.radiusM || 2.0) * 0.95,
      height: (e.radiusM || 2.0) * 1.9,
      mode: 'stagger',
    });

    rec = {
      root: inst.root,
      animCtrl: inst.animCtrl,
      shadow,
      archetype: e.archetype,
      poolKey,
      lastAnim: 'idle',
    };
    enemyVisuals.set(e.id, rec);
    return rec;
  }

  function ensureVaultVisual(vault) {
    let rec = vaultVisuals.get(vault.id);
    if (rec) return rec;
    if (recycledVaultVisuals.length > 0) {
      const rv = recycledVaultVisuals.pop();
      rv.root.name = `SalvageVault_${vault.id}`;
      rv.root.visible = true;
      vaultVisuals.set(vault.id, rv);
      return rv;
    }
    if (instantiationBudget.active && instantiationBudget.used >= instantiationBudget.max) return null;
    const ctx = getContext();
    if (!requestModelLazily('prop_salvage_beacon', !ctx.inTitleMode)) return null;
    const inst = assetLoader.instantiateModel('prop_salvage_beacon', {
      isActor: false,
      applyUnderwater: true,
    });
    if (!inst) return null;
    if (instantiationBudget.active) instantiationBudget.used++;
    inst.root.name = `SalvageVault_${vault.id}`;
    vaultsGroup.add(inst.root);
    rec = { root: inst.root };
    vaultVisuals.set(vault.id, rec);
    return rec;
  }

  let cachedTorpedoTemplate = null;

  function getTorpedoTemplate() {
    if (!cachedTorpedoTemplate) {
      const ctx = getContext();
      if (!requestModelLazily('prop_harpoon_torpedo', !ctx.inTitleMode)) return null;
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
        root.traverse((o) => { if (o.isMesh) o.userData._sharedWithTemplate = true; });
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
      root.userData.ownsGeometry = true;
      root.userData.ownsMaterial = true;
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
    const maxSafeW = Math.min(window.innerWidth, Math.round(window.innerHeight * (16 / 9)));
    const minX = Math.max(24, Math.floor((window.innerWidth - maxSafeW) * 0.5) + 24);
    const maxX = window.innerWidth - minX;
    if (x < minX || x > maxX || y < 24 || y > window.innerHeight - 96) return null;
    return { x, y };
  }

  function syncAllVisuals(dt, alpha = 1.0) {
    const ctx = getContext();
    const { matchState, localPlayerId, inTitleMode, activeLookDevPreset, elapsedSec, ui, lp } = ctx;
    if (!matchState) return;
    instantiationBudget.active = true;
    instantiationBudget.used = 0;
    try {
      syncAllVisualsInner(dt, ctx, Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1.0)));
    } finally {
      instantiationBudget.active = false;
    }
  }

  function lerpAngleRad(a, b, t) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  function syncAllVisualsInner(dt, ctx, alpha = 1.0) {
    const { matchState, localPlayerId, inTitleMode, activeLookDevPreset, elapsedSec, ui, lp } = ctx;
    const nowMs = performance.now();
    const uiScreen = String(ui?.getScreen?.() || 'TITLE').toUpperCase();
    // Sync Live-3D Submerged Abyssal Dry-Dock Alcove (ONLY visible during inTitleMode, hidden instantly on deploy!)
    const heroAnchor = lp || matchState.players?.[0] || null;
    const heroGroundY = heroAnchor
      ? sampleSeabedHeight(heroAnchor.pos[0], heroAnchor.pos[2], matchState.seed)
      : -26.8;
    const hangarInspect = Boolean(
      !activeLookDevPreset &&
      (typeof ctx.isHangarInspect === 'function' ? ctx.isHangarInspect() : (typeof document !== 'undefined' && document.body?.dataset?.v8DeckOpen === 'true'))
    );
    v3TitleStage?.update?.({
      inTitleMode: Boolean(inTitleMode && !activeLookDevPreset),
      hangarInspect,
      uiScreen,
      elapsedSec,
      heroWorldPos: heroAnchor?.pos || [0, -26.8, 0],
      seabedY: heroGroundY,
      seed: matchState.seed,
    });

    // Sync Physical Dive-Bell Extraction Gates & Cross-Shelf Sonar-Beacon Shafts
    v3TrenchShelves?.sync?.(matchState, dt, {
      inTitleMode: Boolean(inTitleMode || activeLookDevPreset),
      elapsedSec,
      localPlayer: lp,
    });

    // Sync v5.0 Dynamic Mid-Dive Ocean Events (Coral Pillars, Towable Reactor Cores, Leviathan Pass)
    v5BiomeEvents?.sync?.(matchState, dt, {
      inTitleMode: Boolean(inTitleMode || activeLookDevPreset),
      elapsedSec,
    });
    setV7FaunaObstacles(matchState.v16Colliders);
    const hideV16World = Boolean(inTitleMode || activeLookDevPreset);
    const caveRes = v16CavesMining?.sync?.(matchState, dt, {
      inTitleMode: hideV16World,
      elapsedSec,
      localPlayer: lp,
      getMuzzleScenePos: (pid, out) => getPlayerMuzzleScenePosition(pid, 'primary', out),
    });
    if (sharedUniforms?.uCaveDarkness) {
      const targetCaveDark = hideV16World
        ? 0.0
        : (Number.isFinite(lp?.caveDarkness) ? lp.caveDarkness : (caveRes?.caveDarkness ?? 0.0));
      sharedUniforms.uCaveDarkness.value += (targetCaveDark - sharedUniforms.uCaveDarkness.value) * Math.min(1, Math.max(0.05, (dt || 0.016) * 5.0));
    }
    v16AbyssalFauna?.sync?.(matchState, dt, {
      inTitleMode: hideV16World,
      elapsedSec,
      localPlayer: lp,
    });
    cameraCtrl?.setKineticSlowMo?.((matchState.slowMoTimer || 0) > 0 && !inTitleMode);

    const ONLINE_SQUAD_FRAMES = ['breaker', 'goliath', 'specter'];
    const showOnlineSquad = Boolean(inTitleMode && !activeLookDevPreset && uiScreen === 'ONLINE');
    let onlineSlotCursor = 1;

    for (let i = 0; i < matchState.players.length; i++) {
      const p = matchState.players[i];
      // On ONLINE squad staging, ensure distinct wingman silhouettes (goliath / specter / breaker) instead of identical clones
      let visualPlayer = p;
      if (showOnlineSquad && p.id !== localPlayerId && p.frameId === (heroAnchor?.frameId || 'breaker')) {
        const altFrame = ONLINE_SQUAD_FRAMES.find((f) => f !== (heroAnchor?.frameId || 'breaker') && (onlineSlotCursor === 1 ? f === 'goliath' : f === 'specter')) || 'goliath';
        visualPlayer = { ...p, frameId: altFrame };
      }
      const rec = ensurePlayerVisual(visualPlayer);
      if (!rec) continue;

      // Hide background floating mechs on TITLE / MECH_BAY / OPTIONS; on ONLINE stage squad grounded on coral pads!
      const hideInMenu = inTitleMode && p.id !== localPlayerId && !showOnlineSquad;
      rec.root.visible = p.alive && !hideInMenu;
      if (hideInMenu) {
        if (rec.shadow?.mesh) rec.shadow.mesh.visible = false;
        vfx.setFloodlightsEnabled(p.id, false);
        vfx.updateMechThrusters?.(p.id, 0, false, '#22d3ee', dt, null);
        vfx.setOverdriveAuraState(p.id, false);
        if (cursedOrbitalSlots[i]?.group) cursedOrbitalSlots[i].group.visible = false;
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
      } else if (!inTitleMode && alpha < 0.999 && Array.isArray(p.prevPos)) {
        _tmpInterpPos[0] = p.prevPos[0] + (p.pos[0] - p.prevPos[0]) * alpha;
        _tmpInterpPos[1] = p.prevPos[1] + (p.pos[1] - p.prevPos[1]) * alpha;
        _tmpInterpPos[2] = p.prevPos[2] + (p.pos[2] - p.prevPos[2]) * alpha;
        pos = _tmpInterpPos;
        if (Number.isFinite(p.prevYaw)) yaw = lerpAngleRad(p.prevYaw, p.yaw, alpha);
        if (Number.isFinite(p.prevPitch)) pitch = p.prevPitch + (p.pitch - p.prevPitch) * alpha;
        if (Number.isFinite(p.prevRoll)) roll = p.prevRoll + (p.roll - p.prevRoll) * alpha;
      }

      floatingOrigin.worldToSceneVec(pos, _tmpScenePos);
      let groundY = rec._lastGy;
      if (groundY === undefined || Math.abs(pos[0] - rec._lastGx) > 0.35 || Math.abs(pos[2] - rec._lastGz) > 0.35 || rec._lastSeed !== matchState.seed) {
        groundY = sampleSeabedHeight(pos[0], pos[2], matchState.seed);
        rec._lastGy = groundY; rec._lastGx = pos[0]; rec._lastGz = pos[2]; rec._lastSeed = matchState.seed;
      }
      const basis = buildBasisFromEuler(yaw, pitch, roll);
      _tmpFwd.set(basis.forward[0], basis.forward[1], basis.forward[2]);
      _tmpRight.set(basis.right[0], basis.right[1], basis.right[2]);
      const speedMps = Math.hypot(p.vel[0], p.vel[1], p.vel[2]);

      if (inTitleMode && p.id === localPlayerId) {
        // Grounded flush on the raised PBR Bathysphere Launch Gantry Pad (top y = groundY + 0.46, zero sand bleed!)
        _tmpScenePos.y = groundY + 0.46 - floatingOrigin.originY;
        const baseYaw = uiScreen === 'OPTIONS' ? -0.34 : uiScreen === 'MECH_BAY' ? -0.22 : -0.26;
        yaw = baseYaw + (Number(globalThis.__ironreefHangarYawOffset) || 0);
        pitch = 0;
        roll = 0;
      } else if (!inTitleMode && p.locomotionMode === 'seafloor_walk') {
        // Eliminate ~0.25-0.4m visual air gap under boots during SEAFLOOR_WALK stride
        const floorSceneY = groundY - floatingOrigin.originY;
        _tmpScenePos.y = Math.min(_tmpScenePos.y, floorSceneY + 0.06);
      } else if (showOnlineSquad && p.id !== localPlayerId && heroAnchor) {
        const pad = ONLINE_SQUAD_PAD_OFFSETS[Math.min(ONLINE_SQUAD_PAD_OFFSETS.length - 1, onlineSlotCursor++)];
        const wx = heroAnchor.pos[0] + pad[0];
        const wz = heroAnchor.pos[2] + pad[2];
        groundY = sampleSeabedHeight(wx, wz, matchState.seed);
        _tmpScenePos.set(wx - floatingOrigin.originX, groundY - floatingOrigin.originY, wz - floatingOrigin.originZ);
        yaw = onlineSlotCursor === 2 ? -0.52 : onlineSlotCursor === 3 ? 0.34 : -0.18;
        pitch = 0;
        roll = 0;
      }

      rec.root.position.copy(_tmpScenePos);
      // Proximity self-dither failsafe: if backed tightly against cover (<4.2m trail dist), keep local mech from blinding reticle
      if (!inTitleMode && p.id === localPlayerId) {
        const td = cameraCtrl?.getEffectiveTrailDist?.() ?? 9.2;
        rec.root.visible = Boolean(p.alive) && td >= 2.25;
      }
      const inShowcase = Boolean(inTitleMode || (typeof window !== 'undefined' && window.__ironreefV8?.isCommandDeckOpen?.()));
      applyV5BiomechanicalHoverPose(rec, p, elapsedSec, dt, {
        inTitleMode: inShowcase,
        yaw,
        pitch,
        roll,
        forward: basis.forward,
        right: basis.right,
        altitudeAboveGround: Math.max(0, pos[1] - groundY),
      });

      if (rec.shadow) {
        if (p.alive) {
          const shadowFloorY = (inTitleMode && p.id === localPlayerId ? groundY + 0.46 : groundY) - floatingOrigin.originY;
          rec.shadow.syncToActor(_tmpScenePos, shadowFloorY, 16.0);
        } else if (rec.shadow.mesh) {
          rec.shadow.mesh.visible = false;
        }
      }

      const isPrimaryFiring = !inShowcase && ((p.primaryFireAnimTimer || 0) > 0 || p.animState === 'attack_primary');
      const isHarpoonCasting = !inShowcase && ((p.harpoonAnimTimer || 0) > 0 || p.animState === 'harpoon_cast');
      const isStaggered = !inShowcase && ((p.staggerTimer || 0) > 0 || p.animState === 'hit_stagger');
      const isKo = !p.alive || p.animState === 'ko';
      rec.recoilKick = Math.max(0, (rec.recoilKick || 0) - dt * 6.8);
      if (isPrimaryFiring || isHarpoonCasting) {
        rec.combatReadyTimer = 1.0;
      } else {
        rec.combatReadyTimer = Math.max(0, (rec.combatReadyTimer || 0) - dt);
      }

      // Restore clean pre-pitch animated quaternions BEFORE AnimationMixer runs so constant STEP tracks
      // (e.g. Goliath idle upperarmR) NEVER accumulate procedural pitch across frames!
      restoreAimBaseQuats(rec);

      if (rec.animCtrl) {
        let targetClip = inShowcase && !isKo ? 'idle' : (p.animState || 'idle');
        if (isKo) targetClip = 'ko';
        else if (isStaggered) targetClip = 'hit_stagger';
        else if (isHarpoonCasting) targetClip = 'harpoon_cast';
        else if (isPrimaryFiring) targetClip = 'attack_primary';

        if (inShowcase && !isKo) {
          rec.animCtrl.play('idle', { fadeSec: 0.08 });
          rec.animCtrl.mixer.update(Math.max(dt, 0.016));
          rec.lastAnim = 'idle';
        } else if (targetClip === 'idle' || targetClip === 'move' || targetClip === 'boost') {
          rec.animCtrl.updateLocomotionWithFootsteps(dt, {
            speedMps,
            grounded: true,
            baseRunSpeed: 18.0,
            walkThreshold: 2.2,
            runThreshold: 14.5,
            idleClip: 'idle',
            walkClip: p.locomotionMode === 'seafloor_walk' ? 'idle' : 'move',
            runClip: 'boost',
          });
          rec.lastAnim = targetClip;
        } else {
          const isFireClip = targetClip === 'attack_primary' || targetClip === 'harpoon_cast';
          const freshFireStart = isFireClip && rec.lastAnim !== targetClip;
          rec.animCtrl.play(targetClip, {
            fadeSec: isFireClip ? 0.025 : 0.12,
            timeScale: isFireClip ? 1.16 : 1.0,
            once: targetClip === 'ko',
          });
          // Skip opening windup lag on fresh fire start so cannon arm snaps immediately to raised aim pose
          rec.animCtrl.mixer.update(freshFireStart ? Math.max(dt, 0.065) : dt);
          rec.lastAnim = targetClip;
        }
        sessionClipsPlayed.add(rec.animCtrl.activeName || targetClip);
      }

      // Snapshot clean post-mixer animated quaternions before applying procedural aim-pitch ONCE
      snapshotAimBaseQuats(rec);

      // Clamped roll-independent procedural arm / weapon_rifle aim-pitch tracking + Goliath combat-ready guard
      if (!inShowcase && p.alive && !isStaggered && rec.aimBones) {
        const aimActive = isPrimaryFiring || isHarpoonCasting || (rec.combatReadyTimer || 0) > 0 || Boolean(p.lockTargetId);
        const leanComp = -rec.swimLean * (aimActive ? 0.86 : 0.32);
        const pitchLead = THREE.MathUtils.clamp(pitch * (aimActive ? 0.36 : 0.18), -0.46, 0.46);
        const recoilPitch = (rec.recoilKick || 0) * (rec.frameId === 'goliath' ? 0.095 : 0.06);
        const targetAimPitch = THREE.MathUtils.clamp(leanComp + pitchLead + recoilPitch, -0.58, 0.64);
        rec.smoothedAimPitch = (rec.smoothedAimPitch || 0) + (targetAimPitch - (rec.smoothedAimPitch || 0)) * Math.min(1, dt * 16.0);

        // Keep Goliath's heavy right forearm cannon in a crisp combat-ready raised guard during active dives
        // (crossfades smoothly to 0 as attack_primary clip lifts the arm so shot #1 always fires from relY >= 2.2m!)
        const isGoliath = rec.frameId === 'goliath';
        const targetReadyLift = isGoliath ? (isPrimaryFiring ? 0.0 : (rec.combatReadyTimer > 0 ? 0.68 : 0.56)) : 0.0;
        const liftRate = isPrimaryFiring ? 36.0 : (rec.combatReadyTimer > 0 ? 22.0 : 10.0);
        rec.goliathReadyLift = (rec.goliathReadyLift || 0) + (targetReadyLift - (rec.goliathReadyLift || 0)) * Math.min(1, dt * liftRate);

        const needsBoneAim = Math.abs(rec.smoothedAimPitch) > 0.002 || Math.abs(rec.goliathReadyLift) > 0.002;
        if (needsBoneAim) {
          rec.root.updateMatrixWorld(true);
          const bones = rec.aimBones;
          if (bones.spine && Math.abs(rec.smoothedAimPitch) > 0.002) {
            applyMechLocalPitchToBone(rec.root, bones.spine, rec.smoothedAimPitch * 0.22);
          }
          if (bones.weaponRifle) {
            if (Math.abs(rec.smoothedAimPitch) > 0.002) {
              applyMechLocalPitchToBone(rec.root, bones.weaponRifle, rec.smoothedAimPitch * 0.82);
            }
          } else {
            const upperPitch = rec.smoothedAimPitch * 0.72 + rec.goliathReadyLift;
            const forePitch = rec.smoothedAimPitch * 0.22 + rec.goliathReadyLift * 0.18;
            if (bones.upperArmR && Math.abs(upperPitch) > 0.002) {
              applyMechLocalPitchToBone(rec.root, bones.upperArmR, upperPitch);
            }
            if (bones.foreArmR && Math.abs(forePitch) > 0.002) {
              applyMechLocalPitchToBone(rec.root, bones.foreArmR, forePitch);
            }
          }
          if (isHarpoonCasting && bones.upperArmL && !bones.weaponRifle && Math.abs(rec.smoothedAimPitch) > 0.002) {
            applyMechLocalPitchToBone(rec.root, bones.upperArmL, rec.smoothedAimPitch * 0.72);
          }
          rec.root.updateMatrixWorld(true);
        }
      } else {
        rec.smoothedAimPitch = 0;
        rec.goliathReadyLift = 0;
      }

      if (p.hitFlashTimer > 0.12) {
        triggerMechHitFlash(rec.root);
      }

      const tierPal = ['#38bdf8', '#22d3ee', '#2dd4bf', '#fbbf24', '#f59e0b'];
      const v12Tier = Math.max(1, Math.min(5, Math.round(Number(p._v12Mods?.thrusterVisualTier) || 1)));
      const teamCol = p.team === 'bravo' ? '#f59e0b' : (p.isHuman && v12Tier > 1 ? tierPal[v12Tier - 1] : '#22d3ee');
      const seabedSceneY = groundY - floatingOrigin.originY;
      const clearH = _tmpScenePos.y - seabedSceneY;
      const isHovering = !inShowcase && p.alive && (p.locomotionMode === 'hydro_glide' || clearH > 0.85);
      vfx.setFloodlightsEnabled(p.id, p.alive && p.floodlightOn);
      if (p.id === localPlayerId && camera && !inShowcase) {
        camera.getWorldDirection(_tmpCamAimDir);
        vfx.setFloodlightAim?.(p.id, _tmpCamAimDir, dt);
      } else {
        vfx.setFloodlightAim?.(p.id, basis.forward, dt);
      }
      if (rec.v12UpgradeRig) updateV12MechUpgradeRig(rec.v12UpgradeRig, p.upgrades, p.suitPressureTier || 1, elapsedSec);
      vfx.updateMechThrusters?.(
        p.id,
        inShowcase ? 0 : speedMps,
        !inShowcase && p.boostActiveTimer > 0,
        teamCol,
        dt,
        !inTitleMode ? _tmpScenePos : null,
        isHovering
      );
      const horizSpeedMps = Math.hypot(p.vel[0], p.vel[2]);
      vfx.updateMechWake(p.id, _tmpScenePos, _tmpFwd, _tmpRight, horizSpeedMps, p.boostActiveTimer > 0, teamCol);
      const siltDepth = -groundY;
      const siltBiomeId = siltDepth < 70 ? 'coral_shelf' : siltDepth < 175 ? 'kelp_forest' : siltDepth < 350 ? 'sunken_wreck' : siltDepth < 750 ? 'basalt_canyon' : siltDepth < 1350 ? 'abyssal_trench' : 'hadal_void';
      vfx.emitSeabedSkimSilt(
        p.id,
        _tmpScenePos,
        seabedSceneY,
        inTitleMode ? 0 : speedMps,
        dt,
        siltBiomeId
      );
      vfx.setOverdriveAuraState(
        p.id,
        !inTitleMode && (p.staggerTimer > 0 || p.boostActiveTimer > 0.15 || (p.overdriveTimer || 0) > 0),
        p.staggerTimer > 0 ? 'stagger' : (p.overdriveTimer || 0) > 0 ? 'parryable' : 'overdrive'
      );

      // Seabed Mag-Lock Ground Clamps (strictly bounded <= 3.5m seabed-to-boot subtle cyan Fresnel anchors)
      const magSlot = magClampSlots[i];
      if (magSlot) {
        if (!inTitleMode && p.alive && p.magLocked && clearH >= -0.35 && clearH <= 3.5) {
          const clampH = Math.min(3.5, Math.max(0.45, clearH + 0.08));
          const heightFade = 1.0 - THREE.MathUtils.smoothstep(clearH, 2.4, 3.5);
          magSlot.grp.position.set(_tmpScenePos.x, seabedSceneY + 0.08, _tmpScenePos.z);
          magSlot.ring.rotation.y = elapsedSec * 2.2;
          for (let s = 0; s < magSlot.struts.length; s++) {
            magSlot.struts[s].scale.set(1.0, clampH, 1.0);
          }
          const magOp = (0.14 + 0.04 * Math.sin(elapsedSec * 7.0 + i)) * heightFade;
          if (magSlot.mat.uniforms?.uOpacity) magSlot.mat.uniforms.uOpacity.value = magOp;
          magSlot.ringField.setColor('#0ea5e9');
          magSlot.ringField.setOpacity(magOp * 0.50);
          magSlot.grp.visible = magOp > 0.01;
        } else {
          magSlot.grp.visible = false;
        }
      }

      // v3.0 Cursed Relic Glowing Carrier Orbitals
      const curseOrb = cursedOrbitalSlots[i];
      if (curseOrb) {
        const stacks =
          Number(p.curseStacks) ||
          (Array.isArray(p.cursedRelics) ? p.cursedRelics.length : Number(p.cursedRelics) || 0);
        if (!inTitleMode && p.alive && stacks > 0) {
          const tierId = p.cursedTierId || p.carriedRelicTier || (stacks >= 3 ? 'hadal_singularity' : stacks === 2 ? 'abyssal_heart' : 'twilight_relic');
          const cHex = RELIC_TIER_HEX[tierId] || (stacks >= 3 ? 0xf43f5e : stacks === 2 ? 0xe879f9 : 0xf59e0b);
          curseOrb.sync(_tmpScenePos, stacks, cHex, elapsedSec, camera?.position || null);
        } else {
          curseOrb.group.visible = false;
        }
      }

      if (p.tether && p.tether.active) {
        if (!getPlayerMuzzleScenePosition(p.id, 'harpoon', _tmpTetherStart)) {
          _tmpTetherStart.copy(_tmpScenePos).addScaledVector(_tmpRight, -1.25);
          _tmpTetherStart.y += 2.3;
        }
        floatingOrigin.worldToSceneVec(p.tether.anchorPos, _tmpTetherEnd);
        vfx.updateHarpoonTether(p.id, _tmpTetherStart, _tmpTetherEnd, p.tether.reeling ? 1.0 : 0.45, true);
      } else {
        vfx.updateHarpoonTether(p.id, _tmpScenePos, _tmpScenePos, 0, false);
      }
    }

    _activeEnemyIds.clear();
    const activeEnemyIds = _activeEnemyIds;
    const lpPos = lp?.pos || null;
    let eliteCrestUsed = 0;
    for (let i = 0; i < matchState.enemies.length; i++) {
      const e = matchState.enemies[i];
      activeEnemyIds.add(e.id);
      const rec = ensureEnemyVisual(e);
      if (!rec) continue;
      const isBoss = e.archetype === 'charybdis_leviathan' || e.archetype === 'kraken_core';
      let outOfFogRange = false;
      let distSqToLp = 0;
      if (lpPos && e.pos) {
        const dx = e.pos[0] - lpPos[0];
        const dy = e.pos[1] - lpPos[1];
        const dz = e.pos[2] - lpPos[2];
        distSqToLp = dx * dx + dy * dy + dz * dz;
        if (!isBoss) outOfFogRange = distSqToLp > 145 * 145;
      }
      rec.root.visible = e.alive && !inTitleMode && !outOfFogRange;
      if (!e.alive || inTitleMode || outOfFogRange) {
        if (rec.shadow?.mesh) rec.shadow.mesh.visible = false;
        vfx.setOverdriveAuraState(e.id, false);
        continue;
      }
      const isFarEnemy = !isBoss && distSqToLp > 65 * 65;
      const farStepDt = isFarEnemy ? ((rec._farAnimDt || 0) + dt) : dt;
      const doFarStep = !isFarEnemy || farStepDt >= 0.05;
      if (isFarEnemy) rec._farAnimDt = doFarStep ? 0 : farStepDt;

      let ePos = e.pos;
      let eYaw = e.yaw;
      if (!inTitleMode && alpha < 0.999 && Array.isArray(e.prevPos)) {
        _tmpInterpPos[0] = e.prevPos[0] + (e.pos[0] - e.prevPos[0]) * alpha;
        _tmpInterpPos[1] = e.prevPos[1] + (e.pos[1] - e.prevPos[1]) * alpha;
        _tmpInterpPos[2] = e.prevPos[2] + (e.pos[2] - e.prevPos[2]) * alpha;
        ePos = _tmpInterpPos;
        if (Number.isFinite(e.prevYaw)) eYaw = lerpAngleRad(e.prevYaw, e.yaw, alpha);
      }
      floatingOrigin.worldToSceneVec(ePos, _tmpScenePos);
      const vibRem = victimHitstopTimers.get(e.id) || 0;
      if (vibRem > 0) {
        const nextVib = Math.max(0, vibRem - (dt || 0.016));
        if (nextVib <= 0) victimHitstopTimers.delete(e.id);
        else victimHitstopTimers.set(e.id, nextVib);
        const amp = (nextVib / 0.065) * 0.16;
        _tmpScenePos.x += Math.sin(elapsedSec * 290.0 + i * 2.1) * amp;
        _tmpScenePos.y += Math.cos(elapsedSec * 330.0 + i * 1.7) * amp * 0.65;
        _tmpScenePos.z += Math.sin(elapsedSec * 260.0 - i * 1.3) * amp;
      }
      if (rec._lastGy === undefined || rec._lastSeed !== matchState.seed || Math.abs(e.pos[0] - rec._lastGx) > 0.4 || Math.abs(e.pos[2] - rec._lastGz) > 0.4) {
        rec._lastGy = sampleSeabedHeight(e.pos[0], e.pos[2], matchState.seed);
        rec._lastGx = e.pos[0]; rec._lastGz = e.pos[2]; rec._lastSeed = matchState.seed;
      }
      if (e.archetype === 'dredge_walker') {
        const floorSceneY = rec._lastGy - floatingOrigin.originY;
        if (_tmpScenePos.y < floorSceneY + 0.02) {
          _tmpScenePos.y = floorSceneY + 0.02;
        }
      }
      rec.root.position.copy(_tmpScenePos);
      rec.root.rotation.order = 'YXZ';
      rec.root.rotation.set(e.pitch * 0.65, eYaw, Math.sin(e.animPhase) * 0.08);

      if (rec.shadow && doFarStep) {
        rec.shadow.syncToActor(_tmpScenePos, rec._lastGy - floatingOrigin.originY, 20.0);
      }

      if (rec.animCtrl && doFarStep) {
        const clipName = _enemyClipMap[e.animState] || 'move';
        rec.animCtrl.play(clipName, { fadeSec: 0.16, timeScale: e.staggerTimer > 0 ? 0.55 : 1.0 });
        rec.animCtrl.mixer.update(farStepDt);
        sessionClipsPlayed.add(clipName);
      }

      if (e.hitFlashTimer > 0.12) {
        triggerMechHitFlash(rec.root);
      }
      const auraMode =
        e.staggerTimer > 0
          ? 'stagger'
          : e.telegraphType === 'parryable'
            ? 'parryable'
            : e.telegraphType === 'unblockable'
              ? 'unblockable'
              : 'overdrive';
      vfx.setOverdriveAuraState(
        e.id,
        e.staggerTimer > 0 ||
          e.telegraphTimer > 0 ||
          e.ramTelegraphTimer > 0 ||
          e.vortexTimer > 0 ||
          e.laserActiveTimer > 0 ||
          Boolean(e.drainActive) ||
          Boolean(e.tetherTargetId),
        auraMode
      );

      // v3.0 Depth-Tier Elite Mutator Crests (soft-shader holographic dorsal chevrons)
      const mutKey =
        e.mutatorId ||
        e.mutator ||
        e.eliteMutator ||
        (Array.isArray(e.mutators) && e.mutators.length > 0 ? e.mutators[0] : null);
      if ((e.isElite || mutKey) && eliteCrestUsed < eliteCrestSlots.length) {
        const crest = eliteCrestSlots[eliteCrestUsed++];
        const crestCol = ELITE_MUTATOR_HEX[mutKey] || ELITE_MUTATOR_HEX.default;
        crest?.sync(_tmpScenePos, (e.radiusM || 2.2) * 1.45 + 1.15, crestCol, camera?.position || null);
      }
    }
    for (let i = eliteCrestUsed; i < eliteCrestSlots.length; i++) {
      if (eliteCrestSlots[i]?.mesh) eliteCrestSlots[i].mesh.visible = false;
    }
    for (const [id, rec] of enemyVisuals.entries()) {
      if (!activeEnemyIds.has(id)) {
        actorsGroup.remove(rec.root);
        if (rec.shadow?.mesh) actorsGroup.remove(rec.shadow.mesh);
        vfx.detachOverdriveAura(id);
        disposeVisualRoot(rec.root, rec.animCtrl, rec.shadow);
        enemyVisuals.delete(id);
      }
    }

    for (let i = 0; i < matchState.salvageVaults.length; i++) {
      const v = matchState.salvageVaults[i];
      const rec = ensureVaultVisual(v);
      if (!rec) continue;
      let vaultTooFar = false;
      if (!inTitleMode && lpPos && v.pos) {
        const dx = v.pos[0] - lpPos[0];
        const dy = v.pos[1] - lpPos[1];
        const dz = v.pos[2] - lpPos[2];
        vaultTooFar = dx * dx + dy * dy + dz * dz > 135 * 135;
      }
      rec.root.visible = !v.claimed && !inTitleMode && !vaultTooFar;
      if (!v.claimed && !inTitleMode && !vaultTooFar) {
        floatingOrigin.worldToSceneVec(v.pos, _tmpScenePos);
        rec.root.position.copy(_tmpScenePos);
        rec.root.rotation.y = elapsedSec * 0.45 + i;
      }
    }

    _activeProjIds.clear();
    const activeProjIds = _activeProjIds;
    for (let i = 0; i < matchState.projectiles.length; i++) {
      const pr = matchState.projectiles[i];
      activeProjIds.add(pr.id);
      const rec = ensureProjectileVisual(pr);
      let prPos = pr.pos;
      if (!inTitleMode && alpha < 0.999 && Array.isArray(pr.prevPos)) {
        _tmpInterpPos[0] = pr.prevPos[0] + (pr.pos[0] - pr.prevPos[0]) * alpha;
        _tmpInterpPos[1] = pr.prevPos[1] + (pr.pos[1] - pr.prevPos[1]) * alpha;
        _tmpInterpPos[2] = pr.prevPos[2] + (pr.pos[2] - pr.prevPos[2]) * alpha;
        prPos = _tmpInterpPos;
      }
      floatingOrigin.worldToSceneVec(prPos, _tmpScenePos);
      rec.root.position.copy(_tmpScenePos);

      const vLen = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
      _tmpFwd.set(pr.vel[0] / vLen, pr.vel[1] / vLen, pr.vel[2] / vLen);
      rec.root.lookAt(_tmpScenePos.x + _tmpFwd.x, _tmpScenePos.y + _tmpFwd.y, _tmpScenePos.z + _tmpFwd.z);

      if (!inTitleMode && lpPos && pr.ownerTeam && pr.ownerTeam !== (lp?.team || 'alpha')) {
        const wx = pr.pos[0] - lpPos[0];
        const wy = pr.pos[1] - lpPos[1];
        const wz = pr.pos[2] - lpPos[2];
        if (wx * wx + wy * wy + wz * wz < 14 * 14) {
          audioStudio?.playProjectileWhizby?.(pr.pos, vLen, pr.id);
        }
      }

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
        disposeVisualRoot(rec.root, null, null);
        projectileVisuals.delete(id);
      }
    }

    const showTactical = !activeLookDevPreset && !inTitleMode;
    v2Group.visible = showTactical;
    if (showTactical) {
      // 1. Sync AEGIS KRAKEN-CORE breakable Thermal Cooling Pylons, Rotating Crimson Containment Laser Grid & Exposed Core
      const kraken = matchState.enemies.find((e) => e.alive && e.archetype === 'kraken_core');
      if (kraken) {
        floatingOrigin.worldToSceneVec(kraken.pos, _tmpScenePos);
        const pylons = Array.isArray(kraken.coolingPylons) ? kraken.coolingPylons : [];
        for (let i = 0; i < krakenPylons.length; i++) {
          const slot = krakenPylons[i];
          const py = pylons[i];
          const pyKey = py?.id || `py_${i}`;
          const wasAlive = prevKrakenPylonAlive.get(pyKey);
          if (py && py.alive && py.pos) {
            const hydrated = ensureKrakenPylonGlb(slot);
            floatingOrigin.worldToSceneVec(py.pos, _tmpFxPos);
            slot.grp.position.copy(_tmpFxPos);
            slot.grp.rotation.y = elapsedSec * 1.15 + i * 2.09;
            const hp01 = Math.max(0.05, (py.hp || 0) / Math.max(1, py.maxHp || 320));
            const heat = 0.38 + (1.0 - hp01) * 0.62;
            slot.haloMat.uniforms.uHeat.value = heat;
            slot.halo.scale.setScalar(0.95 + heat * 0.28 + 0.08 * Math.sin(elapsedSec * 7.0 + i));
            const emInt = 0.38 + (1.0 - hp01) * 0.95 + 0.14 * Math.sin(elapsedSec * 7.5 + i);
            for (let em = 0; em < slot.emissiveMats.length; em++) {
              slot.emissiveMats[em].emissiveIntensity = emInt;
            }
            slot.grp.visible = hydrated;
            // Energy cooling conduit beam linking sculpted pylon pod to Kraken-Core central reactor
            const cDist = Math.max(0.25, _tmpFxPos.distanceTo(_tmpScenePos));
            slot.conduit.position.copy(_tmpFxPos);
            slot.conduit.lookAt(_tmpScenePos);
            slot.conduit.scale.set(1.0, 1.0, cDist);
            slot.conduitMat.opacity = 0.30 + 0.18 * Math.sin(elapsedSec * 9.0 + i);
            slot.conduit.visible = hydrated;
            prevKrakenPylonAlive.set(pyKey, true);
          } else {
            if (wasAlive === true && py?.pos) {
              floatingOrigin.worldToSceneVec(py.pos, _tmpFxPos);
              vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: '#fb923c', scale: 2.5, sparkCount: 22 });
              cameraRig?.addTrauma?.(0.45 * (ctx.userScreenShake ?? 1));
            }
            prevKrakenPylonAlive.set(pyKey, false);
            slot.grp.visible = false;
            slot.conduit.visible = false;
          }
        }
        if ((kraken.laserActiveTimer || 0) > 0) {
          krakenLaserGroup.position.copy(_tmpScenePos);
          // Match sim checkKrakenLaserGridHit: -dx * sin(ang) + dz * cos(ang) => beam direction (cos(ang), 0, sin(ang))
          krakenLaserGroup.rotation.set(0, -(kraken.laserAngle || 0), 0);
          const pulse = 0.82 + 0.18 * Math.sin(elapsedSec * 24.0);
          krakenLaserCoreMat.opacity = 0.78 * pulse;
          krakenLaserOuterMat.opacity = 0.24 + 0.12 * pulse;
          krakenLaserGroup.visible = true;
        } else {
          krakenLaserGroup.visible = false;
        }
        if (kraken.coreExposed) {
          krakenCoreGlow.position.copy(_tmpScenePos);
          const corePulse = 1.0 + 0.22 * Math.sin(elapsedSec * 10.5);
          krakenCoreGlow.scale.setScalar(corePulse);
          krakenCoreMat.opacity = 0.55 + 0.25 * Math.sin(elapsedSec * 12.0);
          krakenCoreGlow.visible = true;
        } else {
          krakenCoreGlow.visible = false;
        }
      } else {
        for (let i = 0; i < krakenPylons.length; i++) {
          krakenPylons[i].grp.visible = false;
          krakenPylons[i].conduit.visible = false;
        }
        krakenLaserGroup.visible = false;
        krakenCoreGlow.visible = false;
      }

      // 2. Sync Depth-Tier Relics (distance-culled >145m to cut draw calls)
      const relics = Array.isArray(matchState.depthRelics) ? matchState.depthRelics : [];
      const refLp = matchState.players?.[0]?.pos || null;
      let relUsed = 0;
      for (let i = 0; i < relics.length && relUsed < relicSlots.length; i++) {
        const rl = relics[i];
        if (!rl || rl.collected || !rl.pos) continue;
        if (refLp) {
          const rdx = rl.pos[0] - refLp[0], rdy = rl.pos[1] - refLp[1], rdz = rl.pos[2] - refLp[2];
          if (rdx * rdx + rdy * rdy + rdz * rdz > 21025) continue;
        }
        const slot = relicSlots[relUsed++];
        floatingOrigin.worldToSceneVec(rl.pos, _tmpFxPos);
        const bob = Math.sin(elapsedSec * 2.4 + i * 1.1) * 0.06;
        slot.grp.position.set(_tmpFxPos.x, _tmpFxPos.y, _tmpFxPos.z);
        slot.core.position.y = bob;
        slot.core.rotation.y = elapsedSec * 1.9 + i;
        slot.ring.position.y = bob;
        slot.ring.rotation.x = elapsedSec * 2.1;
        slot.ring.rotation.y = elapsedSec * 1.5;
        const hex = RELIC_TIER_HEX[rl.tierId] || 0x22d3ee;
        slot.coreMat.color.setHex(hex);
        if (slot.coreMat.emissive) slot.coreMat.emissive.setHex(hex);
        slot.spireMat.color.setHex(hex);
        slot.spireMat.opacity = 0.10 + 0.05 * Math.sin(elapsedSec * 3.8 + i);
        slot.grp.visible = true;
      }
      for (let i = relUsed; i < relicSlots.length; i++) relicSlots[i].grp.visible = false;

      // 3. Sync Tactical Quick-Ping 3D World Pillars (attack / extract / regroup / relic)
      const pings = Array.isArray(matchState.activePings) ? matchState.activePings : [];
      let pingUsed = 0;
      for (let i = 0; i < pings.length && pingUsed < pingSlots.length; i++) {
        const pg = pings[i];
        if (!pg || !pg.pos) continue;
        const life01 = 1.0 - Math.min(1, (pg.age || 0) / Math.max(1, pg.maxAge || 14));
        if (life01 <= 0.01) continue;
        const slot = pingSlots[pingUsed++];
        floatingOrigin.worldToSceneVec(pg.pos, _tmpFxPos);
        slot.grp.position.copy(_tmpFxPos);
        const hex = PING_TYPE_HEX[pg.type] || 0x22d3ee;
        slot.mat.color.setHex(hex);
        const pingOp = Math.min(0.75, life01 * (0.48 + 0.24 * Math.sin(elapsedSec * 8.0 + i)));
        slot.mat.opacity = pingOp;
        slot.ringField.setColor(hex);
        slot.ringField.setOpacity(pingOp);
        const rPulse = 1.0 + 0.35 * ((elapsedSec * 1.5 + i * 0.3) % 1.0);
        slot.ring.scale.set(rPulse, 1.0, rPulse);
        slot.grp.visible = true;
      }
      for (let i = pingUsed; i < pingSlots.length; i++) pingSlots[i].grp.visible = false;

      // Sync Hero Landmarks & Wreck SOS Beacons when chunkManager is linked
      const cm = chunkManager || ctx.chunkManager || getSharedChunkManager();
      if (cm && typeof cm.syncHeroLandmarks === 'function') {
        cm.syncHeroLandmarks(matchState, dt);
      }
    } else {
      for (let i = 0; i < magClampSlots.length; i++) magClampSlots[i].grp.visible = false;
    }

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

    audioStudio.processSimEvents(events, lp.pos, matchState.enemies, localPlayerId);

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.kind === 'projectile_fire' && (ev.muzzlePos || ev.pos)) {
        const ownerRec = ev.ownerId ? playerVisuals.get(ev.ownerId) : null;
        const isHarpoon = ev.type === 'harpoon';
        let socketUsed = false;
        if (ownerRec) {
          ownerRec.recoilKick = 1.0;
          ownerRec.combatReadyTimer = 1.0;
          if (!isHarpoon && ownerRec.animCtrl && ownerRec.lastAnim !== 'attack_primary') {
            restoreAimBaseQuats(ownerRec);
            ownerRec.animCtrl.play('attack_primary', { fadeSec: 0.02, timeScale: 1.16 });
            ownerRec.animCtrl.mixer.update(0.065);
            snapshotAimBaseQuats(ownerRec);
            ownerRec.lastAnim = 'attack_primary';
            ownerRec.goliathReadyLift = 0;
            ownerRec.root?.updateMatrixWorld?.(true);
          }
          let sockKind = isHarpoon ? 'harpoon' : 'primary';
          if (!isHarpoon && ownerRec.frameId === 'breaker') {
            ownerRec.altBarrel = !ownerRec.altBarrel;
            if (ownerRec.altBarrel && ownerRec.sockets?.secondary) sockKind = 'secondary';
          }
          if (ownerRec.sockets?.primary || ownerRec.sockets?.harpoon) {
            socketUsed = Boolean(getPlayerMuzzleScenePosition(ev.ownerId, sockKind, _tmpFxPos));
          }
        }
        if (!socketUsed) {
          floatingOrigin.worldToSceneVec(ev.muzzlePos || ev.pos, _tmpFxPos);
        }
        let flashDir = ev.aimDir || ev.dir || null;
        if (!flashDir && ev.ownerId) {
          const ownerP = matchState.players?.find((pl) => pl.id === ev.ownerId);
          if (ownerP) {
            const ob = buildBasisFromEuler(ownerP.yaw || 0, ownerP.pitch || 0, 0);
            flashDir = ob.forward;
          }
        }
        const col =
          ev.type === 'plasma_lance' || ev.type === 'depth_mortar'
            ? '#f59e0b'
            : ev.type === 'emp_torpedo'
              ? '#a855f7'
              : '#38bdf8';
        vfx.spawnMuzzleFlash?.(_tmpFxPos, camera, {
          colorHex: col,
          scale: ev.type === 'depth_mortar' || ev.type === 'torpedo' ? 1.55 : ev.type === 'plasma_lance' ? 1.32 : 1.18,
          dir: flashDir,
        });
        if (ev.ownerId === localPlayerId) {
          ui?.pulseCrosshairRecoil?.();
          // Single authoritative camera recoil kick lives in v8_event_dispatch.mjs (zero double kick!)
        }
      } else if (ev.kind === 'campaign_stage_advance') {
        if (ev.pos) sharedUniforms?.triggerBiolumPulse?.(ev.pos, 1.25, '#22d3ee');
      } else if (ev.kind === 'extraction_unlocked') {
        if (ev.pos) {
          floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
          vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: '#fbbf24', scale: 2.2, sparkCount: 16 });
          sharedUniforms?.triggerBiolumPulse?.(ev.pos, 1.4, '#fbbf24');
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
        // Selective hitstop handled inside sim_step.mjs (zero double-stacking with fixedEngine!)
        if (ev.targetId) victimHitstopTimers.set(ev.targetId, 0.065);
        if (ev.attackerId === localPlayerId || !ev.attackerId) {
          ui?.flashHitmarker?.({ isCrit: true, isKill: false });
          audioStudio.playHitmarker?.(true, false);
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
          if (ev.targetId) victimHitstopTimers.set(ev.targetId, 0.065);
          ui?.flashContextualPrompt('HULL STAGGER', 1800);
        }
        if (ev.attackerId === localPlayerId && ev.damage > 0) {
          cameraRig.addTrauma((isHeavy ? 0.32 : 0.12) * userScreenShake);
          const isCrit = Boolean(ev.directCore || ev.staggeredNow || ev.flankCrit || ev.rearFlank);
          ui?.flashHitmarker?.({ isCrit, isKill: Boolean(ev.killed) });
          audioStudio.playHitmarker?.(isCrit, Boolean(ev.killed));
          // Numeric damage popups unified in v14_combat_popups_and_cinematics.mjs (zero duplicate legacy popups!)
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
      } else if (ev.kind === 'parry_activate' && ev.pos) {
        biolumRig?.triggerParryFlash?.(ev.pos, false);
        sharedUniforms?.triggerBiolumPulse?.(ev.pos, 0.38, '#38bdf8');
      } else if (ev.kind === 'parry_success' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: '#fbbf24', scale: 2.8, sparkCount: 26 });
        biolumRig?.triggerParryFlash?.(ev.pos, true);
        sharedUniforms?.triggerBiolumPulse?.(ev.pos, 1.5, '#fbbf24');
        if (ev.playerId === localPlayerId) {
          cameraRig.addTrauma(0.48 * userScreenShake);
          inputCtrl.triggerGamepadRumble(0.85, 0.45, 165);
          if (ev.attackerId) victimHitstopTimers.set(ev.attackerId, 0.065);
          ui?.flashHitmarker?.({ isCrit: true, isKill: false });
          ui?.flashContextualPrompt('COUNTER-PULSE PARRY!', 1700);
          const sc = projectWorldToScreen(ev.pos, 2.8);
          if (sc) ui?.spawnDamageNumber?.({ x: sc.x, y: sc.y, label: `PARRY +${Math.round(ev.resonanceBurst || 55)}`, isCrit: true, color: '#FBBF24' });
        }
      } else if (ev.kind === 'overdrive_start' && ev.pos) {
        const odHex = OVERDRIVE_FRAME_HEX[ev.frameId] || '#22d3ee';
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnShockPulseDome?.(_tmpFxPos, camera, { colorHex: odHex, radius: 20 });
        biolumRig?.triggerOverdriveBurst?.(ev.pos, ev.frameId || 'breaker');
        sharedUniforms?.triggerBiolumPulse?.(ev.pos, 1.6, odHex);
        if (ev.playerId === localPlayerId) {
          cameraRig.addTrauma(0.44 * userScreenShake);
          inputCtrl.triggerGamepadRumble(0.9, 0.6, 220);
          ui?.flashContextualPrompt('OVERDRIVE SURGE', 1900);
        }
      } else if (ev.kind === 'harpoon_slam' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnCavitationImpact(_tmpFxPos, camera, { colorHex: '#f59e0b', isCrit: true, scale: 2.5 });
        if (ev.attackerId === localPlayerId) {
          cameraRig.addTrauma(0.52 * userScreenShake);
          inputCtrl.triggerGamepadRumble(0.8, 0.5, 175);
          if (ev.targetId) victimHitstopTimers.set(ev.targetId, 0.065);
          ui?.flashContextualPrompt('HARPOON SLAM!', 1600);
          const sc = projectWorldToScreen(ev.pos, 2.2);
          if (sc) ui?.spawnDamageNumber?.({ x: sc.x, y: sc.y, label: `SLAM ${Math.round(ev.damage || 120)}`, isCrit: true, color: '#F59E0B' });
        }
      } else if (ev.kind === 'relic_collected' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        const tierHex = ev.tierId === 'hadal_artifact' ? '#f43f5e' : ev.tierId === 'twilight_relic' ? '#f59e0b' : '#22d3ee';
        vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: tierHex, scale: 1.9, sparkCount: 16 });
        sharedUniforms?.triggerBiolumPulse?.(ev.pos, 1.25, tierHex);
        if (ev.playerId === localPlayerId) {
          ui?.flashContextualPrompt(`RELIC +${Math.round(ev.value || 220)}`, 1800);
        }
      } else if (ev.kind === 'sos_scanned' && ev.pos) {
        sharedUniforms?.triggerSonarPulse?.(ev.pos, 140, 2.2);
        sharedUniforms?.triggerBiolumPulse?.(ev.pos, 1.15, '#22d3ee');
        if (ev.playerId === localPlayerId) {
          ui?.flashContextualPrompt('SOS DECODED', 1900);
        }
      } else if (ev.kind === 'kraken_phase' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: '#ef4444', scale: 3.4, sparkCount: 28 });
        cameraRig.addTrauma(0.58 * userScreenShake);
        ui?.flashContextualPrompt(`KRAKEN-CORE PHASE ${ev.phase || 2}`, 2400);
      } else if (ev.kind === 'mag_lock_toggle' && ev.playerId === localPlayerId) {
        if (ev.pos) {
          floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
          vfx.spawnHarpoonLatchSparks?.(_tmpFxPos, true);
        }
        ui?.flashContextualPrompt((ev.locked ?? ev.magLocked) ? 'MAG-LOCK ANCHORED' : 'MAG-LOCK RELEASED', 1100);
      } else if (ev.kind === 'landmark_entered' && ev.playerId === localPlayerId && ev.name) {
        ui?.flashContextualPrompt(String(ev.name).toUpperCase(), 2400);
      } else if (ev.kind === 'brine_damage' && ev.playerId === localPlayerId) {
        ui?.flashHitVignette?.(0.32);
      } else if (ev.kind === 'quick_ping' && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        const pingHex = ev.pingType === 'attack' ? '#ef4444' : ev.pingType === 'regroup' ? '#10b981' : ev.pingType === 'relic' ? '#fbbf24' : '#22d3ee';
        vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: pingHex, scale: 1.8, sparkCount: 10 });
      } else if ((ev.kind === 'dive_bell_started' || ev.kind === 'dive_bell_bank_start' || ev.kind === 'dive_bell_descend' || ev.kind === 'dive_bell_banked' || ev.kind === 'dive_bell_bank_complete') && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        const bellHex = ev.kind === 'dive_bell_descend' ? '#34d399' : '#fbbf24';
        vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: bellHex, scale: 2.6, sparkCount: 20 });
        sharedUniforms?.triggerBiolumPulse?.(ev.pos, 1.4, bellHex);
      } else if ((ev.kind === 'cursed_relic_collected' || ev.kind === 'cursed_relic_pickup' || ev.kind === 'cursed_synergy_trigger') && ev.pos) {
        floatingOrigin.worldToSceneVec(ev.pos, _tmpFxPos);
        vfx.spawnShockwaveAndSparks?.(_tmpFxPos, camera, { colorHex: '#e879f9', scale: 2.0, sparkCount: 14 });
        sharedUniforms?.triggerBiolumPulse?.(ev.pos, 1.35, '#e879f9');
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

    const aimSol = typeof ctx.getLastAimSolution === 'function' ? ctx.getLastAimSolution() : null;
    let muzzlePip = null;
    if (aimSol?.muzzleObstructed && Array.isArray(aimSol.muzzleImpactPoint) && !inTitleMode) {
      floatingOrigin.worldToSceneVec(aimSol.muzzleImpactPoint, _tmpProj);
      _tmpProj.project(camera);
      if (_tmpProj.z > -1.0 && _tmpProj.z < 1.0) {
        const mx = (_tmpProj.x * 0.5 + 0.5) * window.innerWidth;
        const my = (-_tmpProj.y * 0.5 + 0.5) * window.innerHeight;
        if (Math.hypot(mx - window.innerWidth * 0.5, my - window.innerHeight * 0.5) > 20) {
          muzzlePip = { visible: true, x: mx, y: my };
        }
      }
    }

    let lockScreenPos = null;
    const effectiveLockId = aimSol ? (aimSol.crosshairLockTargetId || null) : (lp.lockTargetId || null);
    if (effectiveLockId && !inTitleMode) {
      const target =
        matchState.enemies.find((e) => e.id === effectiveLockId && e.alive) ||
        matchState.players.find((p) => p.id === effectiveLockId && p.alive);
      if (target) {
        floatingOrigin.worldToSceneVec(target.pos, _tmpProj);
        _tmpProj.y += (target.radiusM || 2.0) * 0.35;
        _tmpProj.project(camera);
        const onScreen = _tmpProj.z > -1.0 && _tmpProj.z < 1.0 && Math.abs(_tmpProj.x) <= 0.96 && Math.abs(_tmpProj.y) <= 0.96;
        if (onScreen) {
          lockScreenPos = {
            onScreen: true,
            visible: true,
            targetId: target.id,
            x: (_tmpProj.x * 0.5 + 0.5) * window.innerWidth,
            y: (-_tmpProj.y * 0.5 + 0.5) * window.innerHeight,
            distM: Math.hypot(target.pos[0] - lp.pos[0], target.pos[1] - lp.pos[1], target.pos[2] - lp.pos[2]),
            hpRatio: target.hp / Math.max(1, target.maxHp),
            resonanceRatio:
              target.staggerTimer > 0 ? 1.0 : (target.resonance || 0) / Math.max(1, target.maxResonance || 100),
            staggered: target.staggerTimer > 0,
            name: target.name || ENEMY_ARCHETYPES[target.archetype]?.displayName || 'TARGET',
            aimHitKind: aimSol?.hitKind || 'none',
            aimHitWeakNode: Boolean(aimSol?.hitWeakNode),
            muzzlePip,
          };
        }
      }
    }
    if (!lockScreenPos && (aimSol?.hitKind === 'enemy' || muzzlePip)) {
      lockScreenPos = {
        visible: false,
        onScreen: false,
        aimHitKind: aimSol?.hitKind || 'none',
        aimHitWeakNode: Boolean(aimSol?.hitWeakNode),
        muzzlePip,
      };
    }

    _bearingBlipsBuf.length = 0;
    const bearingBlips = _bearingBlipsBuf;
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
      if (e.alive && (e.archetype === 'charybdis_leviathan' || e.archetype === 'kraken_core')) {
        pushBlip(e.pos, 'leviathan', 1.25);
      }
    }
    for (const rl of matchState.depthRelics || []) {
      if (!rl.collected && rl.pos) pushBlip(rl.pos, 'salvage', rl.tierId === 'hadal_artifact' ? 1.2 : 0.9);
    }
    if (matchState.v8Campaign?.active || matchState.v12Quests?.trackedQuestId) {
      const wp = resolveUnifiedWaypoint(matchState, lp);
      if (wp?.worldPos) {
        const dx = wp.worldPos[0] - lp.pos[0];
        const dz = wp.worldPos[2] - lp.pos[2];
        if (Math.hypot(dx, dz) > 4) {
          let rel = Math.atan2(-dx, -dz) - lp.yaw;
          while (rel > Math.PI) rel -= Math.PI * 2;
          while (rel < -Math.PI) rel += Math.PI * 2;
          bearingBlips.push({ relAngleRad: Math.max(-1.52, Math.min(1.52, rel)), distM: Math.hypot(dx, dz), kind: wp.kind === 'side_quest' ? 'side_quest' : 'objective', strength: 1.5 });
        }
      }
    }
    for (const pg of matchState.activePings || []) {
      if (pg.pos) pushBlip(pg.pos, pg.type === 'attack' ? 'bravo' : 'salvage', 1.15);
    }
    for (const v of matchState.salvageVaults) {
      if (!v.claimed) pushBlip(v.pos, 'salvage', 0.85);
    }
    const diveBells = matchState.v3Tier?.diveBells || matchState.diveBells || [];
    for (let i = 0; i < diveBells.length; i++) {
      const db = diveBells[i];
      if (db?.pos && db.status !== 'completed') pushBlip(db.pos, 'salvage', 1.2);
    }
    if (matchState.mode === 'pvpve_2v2') {
      for (const pl of matchState.players) {
        if (pl.alive && pl.team !== lp.team) pushBlip(pl.pos, 'bravo', 1.0);
      }
    }

    const basis = buildBasisFromEuler(lp.yaw, lp.pitch, 0);
    audioStudio.updateListener(lp.pos, basis.forward, basis.up);
    let boss = null;
    let bossDist = 999;
    for (let i = 0; i < matchState.enemies.length; i++) {
      const e = matchState.enemies[i];
      if (!e.alive || (e.archetype !== 'charybdis_leviathan' && e.archetype !== 'kraken_core')) continue;
      const d = Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]);
      if (d < bossDist) {
        bossDist = d;
        boss = e;
      }
    }
    const extractionActive = !!(matchState.extractions && matchState.extractions.some((ex) => ex.status === 'active'));
    audioStudio.updateEnvironment({
      depthM: lp.depthM,
      speedMps: Math.hypot(lp.vel[0], lp.vel[1], lp.vel[2]),
      boostActive: lp.boostActiveTimer > 0,
      crushStress: lp.crushStress,
      staggered: lp.staggerTimer > 0,
      combatIntensity: Math.min(1, matchState.projectiles.length * 0.12 + (lp.lockTargetId ? 0.35 : 0.08)),
      bossProximity: Math.max(0, Math.min(1, 1.0 - bossDist / 180)),
      extractionActive,
    });

    const inLookDevMode = !!activeLookDevPreset;
    let bossHud = null;
    const bossEngaged = Boolean(boss && (bossDist <= 165 || (boss.hp < boss.maxHp && bossDist <= 280)));
    if (boss && bossEngaged && !inTitleMode && !inLookDevMode) {
      const isKraken = boss.archetype === 'kraken_core';
      bossHud = {
        visible: true,
        name: isKraken ? 'AEGIS KRAKEN-CORE' : 'CHARYBDIS',
        archetype: boss.archetype,
        hp: boss.hp,
        maxHp: boss.maxHp,
        hpRatio: boss.hp / Math.max(1, boss.maxHp),
        phase: boss.phase || 1,
        vortexActive: (boss.vortexTimer || 0) > 0,
        laserActive: (boss.laserActiveTimer || 0) > 0,
        coreExposed: Boolean(boss.coreExposed),
        pylonsAlive: Array.isArray(boss.coolingPylons) ? boss.coolingPylons.filter((p) => p.alive).length : 0,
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

    _worldMarkersBuf.length = 0;
    const worldMarkers = _worldMarkersBuf;
    if (!inTitleMode && !inLookDevMode) {
      const vwM = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
      const vhM = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;
      const camWorldX = camera ? camera.position.x + floatingOrigin.originX : lp.pos[0];
      const camWorldY = camera ? camera.position.y + floatingOrigin.originY : lp.pos[1] + 5;
      const camWorldZ = camera ? camera.position.z + floatingOrigin.originZ : lp.pos[2] + 12;

      const isMarkerOccludedBySeabed = (worldPos, yOff) => {
        const tx = worldPos[0];
        const ty = worldPos[1] + yOff;
        const tz = worldPos[2];
        for (const t of [0.25, 0.50, 0.75]) {
          const rx = camWorldX + (tx - camWorldX) * t;
          const ry = camWorldY + (ty - camWorldY) * t;
          const rz = camWorldZ + (tz - camWorldZ) * t;
          if (ry < sampleSeabedHeight(rx, rz, matchState.seed) + 0.65) return true;
        }
        return false;
      };

      const projectMarker = (worldPos, yOff, kind, label, progress, { alwaysShow = false } = {}) => {
        if (worldMarkers.length >= 4) return;
        const dist = Math.hypot(worldPos[0] - lp.pos[0], worldPos[2] - lp.pos[2]);
        if (!alwaysShow && dist > 14 && isMarkerOccludedBySeabed(worldPos, yOff)) return;
        const sc = projectWorldToScreen(worldPos, yOff);
        if (!sc) return;
        if (!alwaysShow && dist > 24 && sc.y > vhM * 0.66 && Math.abs(sc.x - vwM * 0.5) < vwM * 0.30) return;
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
      const activeBells = matchState.v3Tier?.diveBells || matchState.diveBells || [];
      if (Array.isArray(activeBells) && activeBells.length > 0) {
        let bestBell = null;
        let bestBellDist = 260;
        for (let i = 0; i < activeBells.length; i++) {
          const b = activeBells[i];
          if (!b?.pos || b.status === 'completed') continue;
          const d = Math.hypot(b.pos[0] - lp.pos[0], b.pos[2] - lp.pos[2]);
          if (b.status === 'banking' || b.status === 'active' || b.status === 'descending') {
            bestBell = b;
            break;
          }
          if (d < bestBellDist) {
            bestBellDist = d;
            bestBell = b;
          }
        }
        if (bestBell) {
          const isBank = bestBell.status === 'banking' || bestBell.status === 'active';
          const isDesc = bestBell.status === 'descending';
          const prog = isBank
            ? Math.min(1, (bestBell.progressSec || bestBell.progress || 0) / Math.max(1, bestBell.durationSec || 28))
            : 0;
          const lbl = isBank ? `BELL ${Math.round(prog * 100)}%` : 'BELL [F]';
          const bDist = Math.hypot(bestBell.pos[0] - lp.pos[0], bestBell.pos[2] - lp.pos[2]);
          const bellSkip = !isBank && !isDesc && bDist > 14 && isMarkerOccludedBySeabed(bestBell.pos, 6.2);
          const scBell = bellSkip ? null : projectWorldToScreen(bestBell.pos, 6.2);
          const kneeSkip = scBell && !isBank && !isDesc && bDist > 24 && scBell.y > vhM * 0.66 && Math.abs(scBell.x - vwM * 0.5) < vwM * 0.30;
          if (scBell && !kneeSkip && worldMarkers.length < 4) {
            let bx = scBell.x;
            let by = scBell.y;
            if (typeof window !== 'undefined' && window.innerWidth <= 480) {
              const xPct = (bx / Math.max(1, window.innerWidth)) * 100;
              const yPct = (by / Math.max(1, window.innerHeight)) * 100;
              if (xPct >= 22 && xPct <= 80 && yPct >= 32 && yPct <= 84) {
                bx = Math.round(window.innerWidth * 0.18);
                by = Math.round(window.innerHeight * 0.30);
              }
            }
            worldMarkers.push({ visible: true, x: bx, y: by, progress: prog, label: lbl, kind: 'lift' });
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
      if (bestVault && !bossHud?.visible) {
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
      if (Array.isArray(matchState.depthRelics)) {
        let bestRel = null;
        let bestRelD = 150;
        for (let i = 0; i < matchState.depthRelics.length; i++) {
          const rl = matchState.depthRelics[i];
          if (rl.collected || !rl.pos) continue;
          const d = Math.hypot(rl.pos[0] - lp.pos[0], rl.pos[2] - lp.pos[2]);
          if (d < bestRelD) {
            bestRelD = d;
            bestRel = rl;
          }
        }
        if (bestRel) {
          const v3TierMult =
            bestRel.tierId === 'hadal_singularity' || bestRel.tierId === 'hadal_artifact'
              ? 5
              : bestRel.tierId === 'abyssal_heart'
                ? 4
                : bestRel.tierId === 'twilight_relic'
                  ? 2.5
                  : bestRel.multiplier || 1;
          projectMarker(bestRel.pos, 3.0, 'relic', `RELIC ${v3TierMult}X`, 1.0);
        }
      }
      if (Array.isArray(matchState.sosBeacons)) {
        for (let i = 0; i < matchState.sosBeacons.length; i++) {
          const sb = matchState.sosBeacons[i];
          if (sb.scanned || !sb.pos) continue;
          const d = Math.hypot(sb.pos[0] - lp.pos[0], sb.pos[2] - lp.pos[2]);
          if (d < 130) {
            const pct = Math.round((sb.scanProgress || 0) * 100);
            projectMarker(sb.pos, 3.2, 'sos', pct > 5 ? `SOS ${pct}%` : 'SOS BEACON', sb.scanProgress || 0);
            break;
          }
        }
      }
      if (Array.isArray(matchState.activePings)) {
        for (let i = matchState.activePings.length - 1; i >= 0; i--) {
          const pg = matchState.activePings[i];
          if (!pg?.pos) continue;
          projectMarker(pg.pos, 4.0, 'ping', String(pg.type || 'PING').toUpperCase(), 1.0, { alwaysShow: true });
          break;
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
      const defBonus = !won ? computeDefeatTelemetryBonus(lp.carriedSalvage || 0, matchState.timeSec || 0) : { totalCr: 0 };
      const contractBonus = won && matchState.contract?.completed ? matchState.contract.bonusSalvage || 0 : 0;
      ui.showMatchResult({
        victory: won,
        operationId: matchState.operationId || 'op_1_sunlit_shelf',
        salvageEarned: earned + defBonus.totalCr,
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
      const restore = [];
      const warmPos = camera
        ? new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(4.5).add(camera.position)
        : new THREE.Vector3(0, -18, -4.5);

      const stageWarmObj = (obj, scale = 0.04) => {
        if (!obj) return;
        const pVis = obj.visible;
        const pPos = obj.position.clone();
        const pSc = obj.scale.clone();
        const savedFc = [];
        obj.traverse((o) => {
          if (o.isMesh || o.isPoints) {
            savedFc.push([o, o.frustumCulled]);
            o.frustumCulled = false;
          }
        });
        obj.visible = true;
        obj.position.copy(warmPos);
        obj.scale.setScalar(scale);
        restore.push(() => {
          obj.visible = pVis;
          obj.position.copy(pPos);
          obj.scale.copy(pSc);
          for (let i = savedFc.length - 1; i >= 0; i--) savedFc[i][0].frustumCulled = savedFc[i][1];
        });
      };

      // Keep ALL VFX shaders (muzzle flash+halo, shockwave, sparks, sonar shell, tactical overlays,
      // ribbons, FLIP_SIDED basic/depth) visible through main.mjs's live EffectComposer pipeline.renderFrame()!
      if (vfx && typeof vfx.beginComposerPrewarm === 'function' && camera) {
        const cleanupVfx = vfx.beginComposerPrewarm(camera);
        if (typeof cleanupVfx === 'function') restore.push(cleanupVfx);
      }

      const tpl = getTorpedoTemplate();
      if (tpl && !tpl.parent) {
        tpl.visible = true;
        projectilesGroup.add(tpl);
        restore.push(() => projectilesGroup.remove(tpl));
      }
      // Pre-warm createSoftFresnelFieldMesh (65ms!) + makeMagAnchorStrutMat + pings + orbitals + crests + Kraken VFX
      if (magClampSlots[0]?.grp) {
        stageWarmObj(magClampSlots[0].grp, 0.08);
        const pOp = magClampSlots[0].mat?.uniforms?.uOpacity?.value ?? 0.55;
        if (magClampSlots[0].mat?.uniforms?.uOpacity) magClampSlots[0].mat.uniforms.uOpacity.value = 0.55;
        magClampSlots[0].ringField?.setOpacity?.(0.55);
        restore.push(() => {
          if (magClampSlots[0].mat?.uniforms?.uOpacity) magClampSlots[0].mat.uniforms.uOpacity.value = pOp;
        });
      }
      stageWarmObj(pingSlots[0]?.grp, 0.04);
      stageWarmObj(cursedOrbitalSlots[0]?.group, 0.05);
      stageWarmObj(eliteCrestSlots[0]?.mesh, 0.05);
      stageWarmObj(krakenPylons[0]?.grp, 0.04);
      stageWarmObj(krakenPylons[0]?.conduit, 0.04);
      stageWarmObj(krakenLaserGroup, 0.01);

      return () => {
        for (let i = restore.length - 1; i >= 0; i--) restore[i]();
      };
    },
    ensurePlayerVisual,
    ensureEnemyVisual,
    ensureVaultVisual,
    applyLocalLivery,
    getLocalMuzzleWorldPositions,
    syncAllVisuals,
    processSimFeedbackEvents,
    updateHudAndAudio,
    getTitleStage: () => v3TitleStage,
    getTrenchShelves: () => v3TrenchShelves,
  };
}
