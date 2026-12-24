// Pure deterministic v8.0 Dual-State Hydro-Mech Locomotion Solver.
// Seamless SEAFLOOR_WALK (weighted negative trim, stride footsteps, Space Hydro-Launch)
// <-> HYDRO_GLIDE (buoyant 3D swimming, banking hydrodynamic lift, surface wave bobbing).
// Strictly dt-invariant exponential damping for 30/60/120 Hz determinism. Zero DOM / Three.js.

import { clamp } from './prng.mjs';

export const WALK_ENGAGE_ALTITUDE_M = 1.85;
export const WALK_MAX_SLOPE = 0.212; // ~38 deg walkable seabed incline (1 - normalY)
export const HYDRO_LAUNCH_IMPULSE_MPS = 15.5;
export const HYDRO_LAUNCH_GRACE_SEC = 0.35;
export const COYOTE_GROUND_GRACE_SEC = 0.10;
export const SURFACE_BOB_BAND_Y = -4.0;

export function createHydroLocomotionState() {
  return {
    locomotionMode: 'hydro_glide',
    stridePhase: 0,
    lastStepHalfCycle: 0,
    launchGraceTimer: 0,
    coyoteGroundTimer: 0,
    surfaceBobbing: false,
    walkBlend: 0,
  };
}

function ensureFields(body) {
  if (!body.locomotionMode) body.locomotionMode = 'hydro_glide';
  if (!Number.isFinite(body.stridePhase)) body.stridePhase = 0;
  if (!Number.isFinite(body.lastStepHalfCycle)) body.lastStepHalfCycle = 0;
  if (!Number.isFinite(body.launchGraceTimer)) body.launchGraceTimer = 0;
  if (!Number.isFinite(body.coyoteGroundTimer)) body.coyoteGroundTimer = 0;
  if (!Number.isFinite(body.walkBlend)) body.walkBlend = 0;
}

/**
 * Step Dual-State Seafloor Walking / Hydro-Glide Swimming transitions and forces.
 * Returns { locomotionMode, footstepEvent, hydroLaunchEvent, surfaceBobbing, walkSeatingAccY, bankLiftAccY, surfaceWaveAccY }.
 */
export function evaluateV8HydroLocomotion(body, control, worldSample, clearanceY, dt, {
  alive = true,
  staggered = false,
  timeSec = 0,
  forwardSpeed = 0,
  surface = 'sand',
} = {}) {
  ensureFields(body);
  const safeDt = Math.max(0, Math.min(0.05, Number(dt) || 1 / 60));
  body.launchGraceTimer = Math.max(0, body.launchGraceTimer - safeDt);

  const altM = (body.pos?.[1] ?? 0) - clearanceY;
  const nY = worldSample?.normal?.[1] ?? 1.0;
  const slope = 1.0 - nY;
  const walkableSlope = slope <= WALK_MAX_SLOPE;
  const nearGround = altM <= (body.locomotionMode === 'seafloor_walk' && Math.hypot(body.vel[0] || 0, body.vel[2] || 0) > 1.0 ? WALK_ENGAGE_ALTITUDE_M + 0.25 : WALK_ENGAGE_ALTITUDE_M);
  const heaveIn = clamp(control?.heave || 0, -1, 1);
  const wantsLaunch = alive && !staggered && (control?.hydroLaunch || heaveIn > 0.25);

  let footstepEvent = null;
  let hydroLaunchEvent = null;
  let walkSeatingAccY = 0;
  let bankLiftAccY = 0;
  let surfaceWaveAccY = 0;
  let surfaceBobbing = false;

  if (alive && !staggered && nearGround && walkableSlope) {
    body.coyoteGroundTimer = COYOTE_GROUND_GRACE_SEC;
  } else {
    body.coyoteGroundTimer = Math.max(0, body.coyoteGroundTimer - safeDt);
  }

  // Spacebar Hydro-Launch from seafloor (or within 100ms coyote grace off ledges)
  if (wantsLaunch && (body.locomotionMode === 'seafloor_walk' || body.coyoteGroundTimer > 0) && body.launchGraceTimer <= 0) {
    body.launchGraceTimer = HYDRO_LAUNCH_GRACE_SEC;
    body.coyoteGroundTimer = 0;
    body._hydroLaunchActive = true;
    body.locomotionMode = 'hydro_glide';
    if (body.vel[1] < HYDRO_LAUNCH_IMPULSE_MPS * 0.72) {
      body.vel[1] = Math.max(body.vel[1] + HYDRO_LAUNCH_IMPULSE_MPS * 0.78, HYDRO_LAUNCH_IMPULSE_MPS);
    }
    hydroLaunchEvent = {
      kind: 'hydro_launch',
      pos: [body.pos[0], clearanceY - 0.8, body.pos[2]],
      intensity: 1.0,
    };
  } else if (body._hydroLaunchActive && heaveIn <= 0.1 && body.vel[1] > 6.0 && !control?.boost) {
    // Variable jump/launch cut on early Space release for crisp vertical control
    body.vel[1] *= 0.55;
    body._hydroLaunchActive = false;
  } else if (body.vel[1] <= 2.0) {
    body._hydroLaunchActive = false;
  }
  if (hydroLaunchEvent) {
    // already transitioned above
  } else if (
    alive &&
    !staggered &&
    nearGround &&
    walkableSlope &&
    body.launchGraceTimer <= 0 &&
    !control?.boost &&
    heaveIn <= 0.25 &&
    body.vel[1] <= 3.2
  ) {
    body.locomotionMode = 'seafloor_walk';
  } else {
    body.locomotionMode = 'hydro_glide';
  }

  const targetWalkBlend = body.locomotionMode === 'seafloor_walk' ? 1.0 : 0.0;
  body.walkBlend += (targetWalkBlend - body.walkBlend) * (1.0 - Math.exp(-9.0 * safeDt));

  if (body.locomotionMode === 'seafloor_walk') {
    // Weighted negative buoyancy seating keeps feet planted along terraced sand contours
    walkSeatingAccY = body.magLocked ? -2.0 : -4.2;
    const horizSpd = Math.hypot(body.vel[0] || 0, body.vel[2] || 0);
    if (horizSpd > 1.0) {
      const strideFreq = clamp(horizSpd * 0.28, 0.9, 2.4);
      body.stridePhase += strideFreq * safeDt * Math.PI * 2;
      const halfCycle = Math.floor(body.stridePhase / Math.PI);
      if (halfCycle > body.lastStepHalfCycle) {
        body.lastStepHalfCycle = halfCycle;
        footstepEvent = {
          kind: 'footstep_seabed',
          side: halfCycle % 2 === 0 ? 'left' : 'right',
          pos: [body.pos[0], clearanceY - 1.1, body.pos[2]],
          intensity: clamp(horizSpd / 14.0, 0.35, 1.0),
          surface: surface || 'sand',
        };
      }
    }
    // Slight seabed traction preserves crisp +12% ground-skim speed without sluggishness
    if (horizSpd > 0.2 && control?.surge === 0 && control?.strafe === 0) {
      const stopDamp = Math.exp(-3.4 * safeDt);
      body.vel[0] *= stopDamp;
      body.vel[2] *= stopDamp;
    }
  } else {
    // Open-water HYDRO_GLIDE: gentle banking lift when carving forward turns
    bankLiftAccY = clamp(0.18 * Math.max(0, forwardSpeed) * Math.abs(Math.sin(body.roll || 0)), 0, 3.2);
    // Surface Gerstner wave swell bobbing near ocean ceiling (-4.0..0m)
    if (body.pos[1] > SURFACE_BOB_BAND_Y && alive) {
      surfaceBobbing = true;
      const surfaceProx = clamp((body.pos[1] - SURFACE_BOB_BAND_Y) / 2.2, 0, 1);
      const t = Number(timeSec) || 0;
      const wave =
        Math.sin(t * 1.76 + body.pos[0] * 0.08 + body.pos[2] * 0.05) * 1.35 +
        Math.cos(t * 1.18 - body.pos[2] * 0.11) * 0.65;
      surfaceWaveAccY = wave * surfaceProx;
    }
  }

  body.surfaceBobbing = surfaceBobbing;

  return {
    locomotionMode: body.locomotionMode,
    stridePhase: body.stridePhase,
    walkBlend: body.walkBlend,
    surfaceBobbing,
    footstepEvent,
    hydroLaunchEvent,
    walkSeatingAccY,
    bankLiftAccY,
    surfaceWaveAccY,
  };
}
