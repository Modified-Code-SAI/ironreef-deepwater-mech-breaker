// Ironreef v3.0: Title & Hangar Showcase Stage Layouts, God-Ray Shaders & Menu Camera Dollies (<= 130 LOC).

export const STAGE_GODRAY_VS = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalMatrix * normal; vN = n / max(length(n), 0.0001);
    vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
    gl_Position = projectionMatrix * mv;
  }`;

export const STAGE_GODRAY_FS = /* glsl */ `
  uniform float uTime; uniform vec3 uColor; uniform float uOpacity; uniform float uPhase;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
    float fres = pow(max(ndotv, 0.0001), 2.15);
    float axial = smoothstep(0.02, 0.16, vUv.y) * (1.0 - smoothstep(0.36, 1.0, vUv.y));
    float shimmer = 0.65 + 0.35 * sin(vUv.x * 18.85 + uTime * 0.95 + uPhase) * cos(vUv.y * 6.5 - uTime * 0.55);
    float a = clamp(fres * axial * shimmer * uOpacity, 0.0, 0.42);
    if (a < 0.004) discard;
    gl_FragColor = vec4(clamp(max(uColor * (0.95 + 0.35 * fres), vec3(0.0)), vec3(0.0), vec3(3.6)), a);
  }`;

export const ONLINE_SQUAD_PAD_OFFSETS = Object.freeze([
  Object.freeze([0.0, 0.0, 0.0]),
  Object.freeze([-3.9, 0.0, 1.6]),
  Object.freeze([4.2, 0.0, 2.0]),
  Object.freeze([-7.2, 0.0, 4.4]),
]);

export const STAGE_PROP_LAYOUT = Object.freeze([
  { key: 'prop_coral_outcrop', pos: [-11.8, -0.6, 5.8], rotY: 0.62, scale: [1.38, 1.32, 1.38], mobile: true },
  { key: 'prop_coral_outcrop', pos: [11.6, -0.8, 5.6], rotY: -1.18, scale: [1.45, 1.24, 1.45], mobile: false },
  { key: 'prop_coral_outcrop', pos: [-6.4, -0.7, 14.8], rotY: 2.25, scale: [1.55, 1.45, 1.55], mobile: false },
  { key: 'prop_scatter_coral_cluster', pos: [-4.15, -0.22, -2.55], rotY: 0.72, scale: [0.96, 0.92, 0.96], mobile: true },
  { key: 'prop_scatter_coral_cluster', pos: [4.15, -0.20, -2.15], rotY: -0.18, scale: [1.02, 0.96, 1.02], mobile: true },
  { key: 'prop_scatter_coral_cluster', pos: [-9.2, -0.32, 8.8], rotY: 1.8, scale: [1.36, 1.28, 1.36], mobile: false },
  { key: 'prop_scatter_coral_cluster', pos: [8.8, -0.32, 7.8], rotY: -2.1, scale: [1.30, 1.22, 1.30], mobile: false },
  { key: 'prop_scatter_reef_boulder', pos: [-9.4, -0.35, -0.9], rotY: 1.35, scale: [1.35, 1.05, 1.35], mobile: true },
  { key: 'prop_scatter_reef_boulder', pos: [9.4, -0.35, -0.6], rotY: -0.95, scale: [1.32, 1.02, 1.32], mobile: true },
  { key: 'prop_scatter_reef_boulder', pos: [-10.4, -0.42, 9.6], rotY: 2.4, scale: [1.48, 1.12, 1.48], mobile: false },
  { key: 'prop_basalt_arch', fallbackKey: 'prop_coral_outcrop', pos: [1.4, -1.1, 16.2], rotY: 0.14, scale: [1.52, 1.38, 1.52], mobile: false },
]);

export const KELP_PLACEMENTS = Object.freeze([
  [-7.2, 2.8, 12.5], [-8.8, 6.5, 14.5], [-4.8, 9.2, 13.0], [-11.5, 1.5, 11.5],
  [7.4, 3.2, 12.8], [9.6, 7.2, 14.2], [5.8, 10.6, 13.6], [12.0, 2.1, 11.0],
  [-2.5, 12.4, 15.2], [3.2, 13.0, 14.8], [-10.4, 9.8, 13.2], [10.8, 10.2, 13.4],
  [-6.0, -3.6, 9.8], [6.8, -2.8, 10.2], [-13.2, 5.5, 12.0], [13.0, 6.0, 12.2],
]);

export const RAY_CONFIGS = Object.freeze([
  { x: -7.8, y: 21.0, z: 12.6, rotZ: -0.58, rotX: 0.18, phase: 0.4 },
  { x: 6.4, y: 21.5, z: 14.2, rotZ: -0.52, rotX: 0.14, phase: 2.3 },
]);

export function getMenuCameraPose(uiScreen = 'TITLE', elapsedSec = 0, _ignoredMobile = false, heroScenePos = null, out = null) {
  const hx = heroScenePos?.x ?? (Array.isArray(heroScenePos) ? heroScenePos[0] : 0);
  const hy = heroScenePos?.y ?? (Array.isArray(heroScenePos) ? heroScenePos[1] : -26.5);
  const hz = heroScenePos?.z ?? (Array.isArray(heroScenePos) ? heroScenePos[2] : 0);
  const t = Number(elapsedSec) || 0;
  const screen = String(uiScreen || 'TITLE').toUpperCase();

  let camX = hx, camY = hy, camZ = hz, lookX = hx, lookY = hy, lookZ = hz;
  let fov = 45, mechYaw = -0.26;
  const mechYOffset = 0.0;

  if (screen === 'MECH_BAY') {
    const orbit = t * 0.28;
    camX = hx + 2.55 + Math.sin(orbit) * 2.40; camY = hy + 2.95 + Math.sin(t * 0.55) * 0.10; camZ = hz - 9.45 + Math.cos(orbit) * 1.05;
    lookX = hx + 1.35; lookY = hy + 2.40; lookZ = hz + 0.25; fov = 45; mechYaw = -0.22;
  } else if (screen === 'ONLINE') {
    const sway = Math.sin(t * 0.22) * 0.85;
    camX = hx + 2.0 + sway; camY = hy + 3.65 + Math.sin(t * 0.4) * 0.12; camZ = hz - 13.4 + Math.cos(t * 0.22) * 0.5;
    lookX = hx + 1.45; lookY = hy + 2.10; lookZ = hz + 1.2; fov = 49; mechYaw = -0.18;
  } else if (screen === 'OPTIONS') {
    const sway = Math.sin(t * 0.16) * 0.65;
    camX = hx + 4.3 + sway; camY = hy + 4.10 + Math.sin(t * 0.35) * 0.12; camZ = hz - 12.8 + Math.cos(t * 0.16) * 0.45;
    lookX = hx + 2.55; lookY = hy + 2.35; lookZ = hz + 1.8; fov = 49; mechYaw = -0.34;
  } else {
    const sway = Math.sin(t * 0.18) * 0.80;
    camX = hx + 2.65 + sway; camY = hy + 3.05 + Math.sin(t * 0.42) * 0.10; camZ = hz - 11.45 + Math.cos(t * 0.18) * 0.42;
    lookX = hx + 1.85; lookY = hy + 2.68; lookZ = hz + 0.45; fov = 46; mechYaw = -0.26;
  }

  if (out) {
    out.position.x = camX; out.position.y = camY; out.position.z = camZ;
    out.lookAt.x = lookX; out.lookAt.y = lookY; out.lookAt.z = lookZ;
    out.fov = fov; out.mechYaw = mechYaw; out.mechYOffset = mechYOffset;
    return out;
  }
  return { position: { x: camX, y: camY, z: camZ }, lookAt: { x: lookX, y: lookY, z: lookZ }, fov, mechYaw, mechYOffset };
}
