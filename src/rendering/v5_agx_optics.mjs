// Ironreef v5.0: AgX Optical Pipeline, WebGPU Capability Probe,
// Context-Loss Resilience, and Biomechanical Hover/Title Pose Controller.
// Unified on three@0.187.0 ('three') — zero 'three/webgpu' dual-import mixing.

import * as THREE from 'three';

export const V5_AGX_BLOOM_DEFAULTS = Object.freeze({
  threshold: 1.08,
  strength: 0.28,
  radius: 0.44,
  exposure: 1.04,
});

const _attachedCanvases = new WeakSet();

/**
 * Apply AgX tone mapping, calibrated HDR selective bloom, and WebGL2 context-loss
 * resilience listeners to an active AAA render pipeline.
 */
export function applyV5AgXOptics(
  pipeline,
  {
    exposure = V5_AGX_BLOOM_DEFAULTS.exposure,
    bloomThreshold = V5_AGX_BLOOM_DEFAULTS.threshold,
    bloomStrength = V5_AGX_BLOOM_DEFAULTS.strength,
    bloomRadius = V5_AGX_BLOOM_DEFAULTS.radius,
    onContextLost = null,
    onContextRestored = null,
  } = {}
) {
  const renderer = pipeline?.renderer || null;
  const bloomPass = pipeline?.bloomPass || null;
  const targetToneMapping =
    typeof THREE.AgXToneMapping === 'number'
      ? THREE.AgXToneMapping
      : THREE.ACESFilmicToneMapping;
  const toneMappingName =
    typeof THREE.AgXToneMapping === 'number' ? 'AgXToneMapping' : 'ACESFilmicToneMapping';

  if (renderer) {
    renderer.toneMapping = targetToneMapping;
    renderer.toneMappingExposure = Number.isFinite(exposure) ? exposure : V5_AGX_BLOOM_DEFAULTS.exposure;
  }

  if (bloomPass) {
    bloomPass.threshold = bloomThreshold;
    bloomPass.strength = bloomStrength;
    bloomPass.radius = bloomRadius;
  }

  const state = {
    toneMappingName,
    toneMapping: targetToneMapping,
    exposure: renderer?.toneMappingExposure ?? exposure,
    contextLost: false,
    contextLostCount: 0,
    contextRestoredCount: 0,
    listenersAttached: false,
    dispose: () => {},
  };

  const canvas = renderer?.domElement || null;
  if (canvas && typeof canvas.addEventListener === 'function' && !_attachedCanvases.has(canvas)) {
    const handleLost = (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      state.contextLost = true;
      state.contextLostCount += 1;
      if (typeof onContextLost === 'function') onContextLost(e, state);
    };
    const handleRestored = (e) => {
      state.contextLost = false;
      state.contextRestoredCount += 1;
      if (renderer) {
        renderer.toneMapping = targetToneMapping;
        renderer.toneMappingExposure = state.exposure;
      }
      if (typeof onContextRestored === 'function') onContextRestored(e, state);
    };
    canvas.addEventListener('webglcontextlost', handleLost, false);
    canvas.addEventListener('webglcontextrestored', handleRestored, false);
    _attachedCanvases.add(canvas);
    state.listenersAttached = true;
    state.dispose = () => {
      canvas.removeEventListener('webglcontextlost', handleLost, false);
      canvas.removeEventListener('webglcontextrestored', handleRestored, false);
      _attachedCanvases.delete(canvas);
      state.listenersAttached = false;
    };
  }

  return state;
}

/**
 * Lightweight WebGPU capability probe for telemetry and future backend readiness.
 * Does NOT import 'three/webgpu' to keep the bundle single-instance and ShaderMaterial-safe.
 */
export async function probeWebGPUCapability() {
  const result = {
    available: false,
    adapterInfo: null,
    activeBackend: 'webgl2_agx_r187',
  };
  try {
    const gpu = typeof navigator !== 'undefined' ? navigator.gpu : null;
    if (!gpu || typeof gpu.requestAdapter !== 'function') return result;
    const adapter = await gpu.requestAdapter();
    if (!adapter) return result;
    result.available = true;
    const info =
      adapter.info ||
      (typeof adapter.requestAdapterInfo === 'function' ? await adapter.requestAdapterInfo() : null);
    if (info) {
      result.adapterInfo = {
        vendor: info.vendor || '',
        architecture: info.architecture || '',
        device: info.device || '',
        description: info.description || '',
      };
    }
  } catch (_) {
    // Graceful fallback — WebGL2 AgX backend stays active.
  }
  return result;
}

/**
 * Biomechanical underwater hover & title-dock grounding pose solver.
 * - Title mode: upright grounded pose with strictly zero Y gap (boots flush on gantry).
 * - Gameplay mode: forward hover lean (-0.14 rad), boost lean (-0.34 rad), clamped dive
 *   pitch so boots never flip straight toward the camera, lateral banking, subtle buoyancy
 *   bob when off the seabed, and crisp recoil kick snap.
 */
export function applyV5BiomechanicalHoverPose(
  rec,
  player,
  elapsedSec = 0,
  dt = 0.016,
  {
    inTitleMode = false,
    yaw = 0,
    pitch = 0,
    roll = 0,
    forward = [0, 0, -1],
    right = [1, 0, 0],
    altitudeAboveGround = 0,
  } = {}
) {
  if (!rec || !rec.root) {
    return { appliedPitch: 0, appliedRoll: 0, hoverBobY: 0, leanRad: 0 };
  }
  const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0.016;
  const lerpAlpha = Math.min(1, safeDt * 8.5);
  rec.swimLean = Number.isFinite(rec.swimLean) ? rec.swimLean : 0;
  rec.hoverBank = Number.isFinite(rec.hoverBank) ? rec.hoverBank : 0;

  rec.root.rotation.order = 'YXZ';

  if (inTitleMode) {
    rec.swimLean += (0 - rec.swimLean) * lerpAlpha;
    rec.hoverBank += (0 - rec.hoverBank) * lerpAlpha;
    rec.root.rotation.set(0, yaw, 0);
    return { appliedPitch: 0, appliedRoll: 0, hoverBobY: 0, leanRad: 0 };
  }

  const vx = player?.vel?.[0] ?? 0;
  const vy = player?.vel?.[1] ?? 0;
  const vz = player?.vel?.[2] ?? 0;
  const fwdSpeed = vx * forward[0] + vy * forward[1] + vz * forward[2];
  const latSpeed = vx * right[0] + vy * right[1] + vz * right[2];
  const boosting = (player?.boostActiveTimer || 0) > 0;
  const moving = Math.hypot(vx, vz) > 1.2 || boosting;

  // Keep OPT-03 exact values near seabed (-0.14 cruise / -0.34 boost); deeper forward dive lean when aloft
  const targetLean = boosting
    ? -0.34
    : altitudeAboveGround > 0.8
      ? THREE.MathUtils.clamp(-0.24 - Math.max(0, fwdSpeed) * 0.008, -0.34, -0.18)
      : moving
        ? THREE.MathUtils.clamp(-0.14 - Math.max(0, fwdSpeed) * 0.0085, -0.28, -0.06)
        : -0.05;
  rec.swimLean += (targetLean - rec.swimLean) * lerpAlpha;

  const targetBank = THREE.MathUtils.clamp(-latSpeed * 0.014, -0.22, 0.22);
  rec.hoverBank += (targetBank - rec.hoverBank) * lerpAlpha;

  // Tightly clamp dive pitch so neutral swimming stays heroic and boots never flip into the camera
  const clampedDivePitch = THREE.MathUtils.clamp(pitch, -0.18, 0.22);
  const recoilSnap = (rec.recoilKick || 0) * 0.035;
  const pitchGain = altitudeAboveGround > 0.8 ? 0.88 : 0.55;
  const appliedPitch = THREE.MathUtils.clamp(clampedDivePitch + rec.swimLean * pitchGain + recoilSnap, -0.34, 0.28);
  const appliedRoll = THREE.MathUtils.clamp(roll + rec.hoverBank, -0.26, 0.26);

  const phaseSeed = typeof player?.id === 'string' ? player.id.charCodeAt(player.id.length - 1) * 0.71 : 0;
  const airWeight = THREE.MathUtils.smoothstep(altitudeAboveGround, 0.25, 1.8);
  const hoverBobY = Math.sin((Number(elapsedSec) || 0) * 2.15 + phaseSeed) * 0.075 * airWeight;

  rec.root.position.y += hoverBobY;
  rec.root.rotation.set(appliedPitch, yaw, appliedRoll);

  return { appliedPitch, appliedRoll, hoverBobY, leanRad: rec.swimLean };
}
