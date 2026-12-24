// Ironreef v16.0: Custom 24x24 currentColor SVG Icon Kit (<= 350 LOC).
// Unified stroke-width="1.75", square caps, miter joins, aria-hidden="true", zero emojis.

const SVG_OPEN = (size = 18, cls = '') =>
  `<svg class="ir-v16-ico${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">`;

export const V16_SVG_PATHS = Object.freeze({
  // Navigation tabs
  map: '<polygon points="3,6 9,3 15,6 21,3 21,18 15,21 9,18 3,21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>',
  suit: '<polygon points="12,2 18,5 19,12 16,21 8,21 5,12 6,5"/><circle cx="12" cy="9" r="2.2"/><line x1="9" y1="15" x2="15" y2="15"/>',
  craft: '<path d="M14 4l6 6-3 3-6-6z"/><path d="M11 7L4 14l2 4 4 2 7-7"/><line x1="3" y1="21" x2="9" y2="15"/>',
  logbook: '<rect x="5" y="3" width="14" height="18"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="12" y1="8" x2="16" y2="8"/><line x1="12" y1="12" x2="16" y2="12"/><line x1="12" y1="16" x2="15" y2="16"/>',
  system: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',

  // Skill branches & keystones
  vanguard: '<polygon points="12,2 19,9 14,9 14,22 10,22 10,9 5,9"/><line x1="7" y1="18" x2="17" y2="18"/>',
  bastion: '<path d="M12 2l8 4v6c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-4z"/><polyline points="8.5,11.5 12,14.5 15.5,11.5"/>',
  phantom: '<polygon points="12,2 21,12 12,22 3,12"/><circle cx="12" cy="12" r="2.8"/><line x1="12" y1="2" x2="12" y2="7"/><line x1="12" y1="17" x2="12" y2="22"/>',
  cannon: '<rect x="3" y="9" width="10" height="6"/><line x1="13" y1="10" x2="21" y2="10"/><line x1="13" y1="14" x2="21" y2="14"/><line x1="6" y1="15" x2="6" y2="19"/>',
  cooling: '<line x1="12" y1="3" x2="12" y2="21"/><line x1="4.2" y1="7.5" x2="19.8" y2="16.5"/><line x1="19.8" y1="7.5" x2="4.2" y2="16.5"/><polyline points="9,5 12,7 15,5"/><polyline points="9,19 12,17 15,19"/>',
  lightning: '<polygon points="13,2 5,13 11,13 10,22 19,10 13,10"/>',
  torpedo: '<path d="M3 10h13l5 2-5 2H3v-4z"/><polyline points="2,7 5,10 2,13"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="12" y1="10" x2="12" y2="14"/>',
  shield: '<path d="M12 3l7 3v6c0 4.2-2.9 7.4-7 9-4.1-1.6-7-4.8-7-9V6l7-3z"/><line x1="12" y1="7" x2="12" y2="16"/><line x1="8" y1="11.5" x2="16" y2="11.5"/>',
  depth: '<line x1="12" y1="3" x2="12" y2="19"/><polyline points="7,14 12,19 17,14"/><line x1="5" y1="5" x2="19" y2="5"/><line x1="7" y1="9" x2="17" y2="9"/>',
  parry: '<path d="M12 3l7 3.5V12c0 4.3-3 7.5-7 9-4-1.5-7-4.7-7-9V6.5L12 3z"/><polyline points="8.5,12.5 11,15 15.5,9.5"/>',
  repair: '<rect x="4" y="6" width="16" height="14"/><path d="M9 6V4h6v2"/><line x1="12" y1="10" x2="12" y2="16"/><line x1="9" y1="13" x2="15" y2="13"/>',
  thruster: '<polygon points="12,3 17,11 14,11 14,16 10,16 10,11 7,11"/><line x1="9" y1="19" x2="9" y2="22"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="15" y1="19" x2="15" y2="22"/>',
  sonar: '<circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4"/><path d="M19.1 4.9a10 10 0 0 1 0 14.2"/><path d="M4.9 19.1a10 10 0 0 1 0-14.2"/>',
  magnet: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-3v8a3 3 0 0 1-6 0V4H6z"/><line x1="6" y1="8" x2="9" y2="8"/><line x1="15" y1="8" x2="18" y2="8"/>',
  crystal: '<polygon points="12,2 18,8 16,20 12,22 8,20 6,8"/><polyline points="6,8 12,11 18,8"/><line x1="12" y1="11" x2="12" y2="22"/>',
  crown: '<polygon points="3,18 4,7 9,12 12,5 15,12 20,7 21,18"/><line x1="4" y1="21" x2="20" y2="21"/>',

  // Resources & Minerals
  coral_quartz: '<polygon points="12,2 19,9 16,21 8,21 5,9"/><polyline points="5,9 12,13 19,9"/><line x1="12" y1="2" x2="12" y2="21"/>',
  abyssal_cobalt: '<polygon points="7,3 17,3 21,12 17,21 7,21 3,12"/><polygon points="9,8 15,8 17,12 15,16 9,16 7,12"/>',
  hadal_voidcrystal: '<polygon points="12,2 17,7 17,17 12,22 7,17 7,7"/><polygon points="12,6 14.5,12 12,18 9.5,12"/><line x1="4" y1="12" x2="7" y2="12"/><line x1="17" y1="12" x2="20" y2="12"/>',
  scrap_titanium: '<polygon points="4,6 14,4 20,10 17,19 7,19 3,13"/><line x1="8" y1="10" x2="15" y2="14"/><circle cx="14" cy="9" r="1.3" fill="currentColor"/>',
  credits: '<polygon points="12,2 21,7 21,17 12,22 3,17 3,7"/><line x1="12" y1="7" x2="12" y2="17"/><path d="M9 10h5M10 14h5"/>',
  alloy: '<polygon points="6,5 18,5 21,12 18,19 6,19 3,12"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="12" y1="5" x2="12" y2="19"/>',
  repair_kit: '<rect x="3" y="7" width="18" height="13"/><path d="M8 7V4h8v3"/><line x1="12" y1="10.5" x2="12" y2="16.5"/><line x1="9" y1="13.5" x2="15" y2="13.5"/>',
  floodlight: '<polygon points="3,8 10,8 15,5 15,19 10,16 3,16"/><line x1="18" y1="8" x2="22" y2="6"/><line x1="18" y1="12" x2="22" y2="12"/><line x1="18" y1="16" x2="22" y2="18"/>',

  // Map & Objectives
  main_star: '<polygon points="12,2 14.9,8.6 22,9.3 16.6,14 18.2,21 12,17.3 5.8,21 7.4,14 2,9.3 9.1,8.6"/>',
  side_hex: '<polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/>',
  cave: '<path d="M3 20V11a9 9 0 0 1 18 0v9H3z"/><path d="M8 20v-6a4 4 0 0 1 8 0v6"/>',
  bell: '<path d="M7 10a5 5 0 0 1 10 0v5l2 2H5l2-2v-5z"/><line x1="12" y1="2" x2="12" y2="5"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  wreck: '<path d="M3 15l4-6h10l4 6-3 4H6l-3-4z"/><line x1="9" y1="9" x2="9" y2="5"/><line x1="14" y1="9" x2="14" y2="6"/><line x1="7" y1="14" x2="17" y2="14"/>',
  whale: '<path d="M3 13c2-4 6-6 11-5 3 .6 5 2.5 7 5l-3 1c-2.5 2-6.5 3-11 2-2-.4-3-1.5-4-3z"/><polyline points="3,13 1,9 4,10"/><circle cx="16.5" cy="11.5" r="1" fill="currentColor"/>',
  skull: '<path d="M6 10a6 6 0 0 1 12 0v4l-2 2v3H8v-3l-2-2v-4z"/><circle cx="9.5" cy="11" r="1.2" fill="currentColor"/><circle cx="14.5" cy="11" r="1.2" fill="currentColor"/><line x1="12" y1="15" x2="12" y2="19"/>',
  player_arrow: '<polygon points="12,3 19,20 12,16 5,20"/>',
  zoom_in: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16" y2="16"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>',
  zoom_out: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16" y2="16"/><line x1="8" y1="11" x2="14" y2="11"/>',
  recenter: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/>',

  // Extra utility & weapon silhouettes
  lock: '<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1.3" fill="currentColor"/>',
  check: '<polyline points="4,12 10,18 20,6"/>',
  crosshair: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/>',
});

export function svgIcon(id, size = 18, cls = '') {
  const body = V16_SVG_PATHS[id] || V16_SVG_PATHS.crosshair;
  return `${SVG_OPEN(size, cls)}${body}</svg>`;
}

export const V16_SVG_ICONS = Object.freeze(
  Object.fromEntries(Object.keys(V16_SVG_PATHS).map((k) => [k, svgIcon(k, 20)]))
);
